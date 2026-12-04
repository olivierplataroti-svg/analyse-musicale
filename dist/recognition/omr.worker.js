// Recognition worker: homr (Python, in Pyodide) driving onnxruntime-web.
//
// The networks run in a separate worker. With JSPI, Python waits for its messages
// as promises. On compatible isolated pages it can also wait on shared memory.
import {cached} from './ort.js'

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/'
const BASE = 'https://dsalex1.github.io/sheetscan/'
const readPython = async name => {
  const response = await fetch(new URL('py/' + name, import.meta.url))
  if (!response.ok) throw new Error('Impossible de charger le moteur de reconnaissance.')
  return response.text()
}
const SHARED = 8 << 20 // room for one segmentation tile or one encoder output
const ARRAYS = { float32: Float32Array, int64: BigInt64Array, uint8: Uint8Array, int32: Int32Array, bool: Uint8Array }

const post = (type, data = {}) => self.postMessage({ type, ...data })
const downloading = (done) => post('status', { text: 'Downloading recognition models (once)…', done })
let stage = 'runtime'

function log(text) {
  if (text.startsWith('Running TrOmr inference')) stage = 'notation'
  post('log', {text})
}

/** Start the networks in the worker behind `port`; returns names() and run() which block for the answer. */
async function startBlockingBridge(port) {
  if (typeof SharedArrayBuffer !== 'function')
    throw new Error('This browser gave the page no shared memory, which the recogniser needs here. Reload the page once; if that does not help, use a current Chrome, Edge or Firefox.')
  const shared = new SharedArrayBuffer(8 + SHARED)
  const flag = new Int32Array(shared, 0, 2) // [answer is there, length of its JSON header]
  const bytes = new Uint8Array(shared, 8)
  await new Promise((resolve, reject) => {
    port.onmessage = ({ data }) => (data.loaded ? resolve() : data.failed ? reject(new Error(data.failed)) : downloading(data.done))
    port.postMessage({ op: 'load', base: BASE, shared })
  })
  const callSync = (message) => {
    Atomics.store(flag, 0, 0)
    port.postMessage(message)
    Atomics.wait(flag, 0, 0)
    const answer = JSON.parse(new TextDecoder().decode(bytes.slice(0, flag[1])))
    if (answer.error) throw new Error(answer.error)
    return answer
  }
  return {
    names: (path) => callSync({ op: 'names', path }),
    run(path, feeds, wanted) {
      const out = callSync({ op: 'run', path, feeds, wanted })
      for (const tensor of Object.values(out)) tensor.data = new ARRAYS[tensor.type](bytes.slice(tensor.at, tensor.at + tensor.length).buffer)
      return out
    },
  }
}

async function startAsyncBridge(port) {
  let pending
  port.onmessage = ({data}) => {
    if ('done' in data) {
      downloading(data.done)
      return
    }
    const reply = pending
    pending = undefined
    if (data.failed) reply?.reject(new Error(data.failed))
    else reply?.resolve(data.value)
  }
  const call = (message) => new Promise((resolve, reject) => {
    pending = {resolve, reject}
    port.postMessage(message)
  })
  await call({op:'load', base:BASE})
  return {
    names: (path) => call({op:'names', path}),
    run: (path, feeds, wanted) => call({op:'run', path, feeds, wanted}),
  }
}

let ready
function init(port, blocking) {
  return (ready ??= (async () => {
    post('status', { text: 'Loading Python runtime…' })
    const { loadPyodide } = await import(/* @vite-ignore */ PYODIDE + 'pyodide.mjs')
    const bridge = blocking ? startBlockingBridge(port) : startAsyncBridge(port)
    bridge.catch(() => {}) // reported below, when awaited

    const pyodide = await loadPyodide({ indexURL: PYODIDE, stderr: log })
    post('status', { text: 'Loading image libraries…' })
    await pyodide.loadPackage(['numpy', 'opencv-python', 'pillow', 'typing-extensions'])
    pyodide.unpackArchive(await cached(`${BASE}homr.zip`), 'zip', { extractDir: '/lib/python3.14/site-packages' })
    const [ortShim, pipeline] = await Promise.all(['ort_shim.py', 'pipeline.py'].map(readPython))
    pyodide.FS.writeFile('/lib/python3.14/site-packages/onnxruntime.py', ortShim)
    pyodide.FS.writeFile('/lib/python3.14/site-packages/pipeline.py', pipeline)
    pyodide.FS.mkdirTree('/work')
    post('status', { text: 'Starting recognition engine…' })
    pyodide.runPython('import pipeline')
    const recognizePage = pyodide.runPython('pipeline.recognize_page')
    const assemble = pyodide.runPython('pipeline.assemble_score')
    const { names, run } = await bridge
    Object.assign(self, { ortNames: names, ortRun: run })
    return { pyodide, recognizePage, assemble, blocking }
  })())
}

const pages = [];
self.onmessage = async ({ data }) => {
  try {
    const { pyodide, recognizePage, assemble, blocking } = await init(data.port,data.blocking);
    if (data.type === 'start') {
      post('ready');
      return;
    }
    if (data.type === 'finish') {
      stage = 'assembly';
      post('result', {xml:assemble(JSON.stringify(pages))});
      return;
    }
    stage = 'segmentation';
    const path='/work/current.png';
    pyodide.FS.writeFile(path,new Uint8Array(data.bytes));
    try {
      const result=blocking ? recognizePage(path,data.index) : await recognizePage.callPromising(path,data.index);
      pages[data.index]=JSON.parse(result);
      post('page', {index:data.index,recognized:true});
    } catch (error) {
      if (/memoryerror|out of memory|allocat|buffer|abort|WebAssembly|runtime error|fetch|HTTP/i.test(String(error))) throw error;
      pages[data.index]=null;
      post('page', {index:data.index,recognized:false,detail:error.message});
    } finally {pyodide.FS.unlink(path);}
  } catch (error) {
    post('error', {stage,text:String(error?.message ?? error)});
  }
};
