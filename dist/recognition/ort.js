// The three recognition networks on onnxruntime-web, behind the two calls the Python side
// needs (see py/ort_shim.py). Used inside the recognition worker where the browser has
// WebAssembly JSPI, and in a worker of its own (ort.worker.js) where it has not.
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/'
const MODELS = ['segnet', 'encoder', 'decoder']

let ort
let assetBase
let reportProgress
let phase
const sessions = {}
const downloads = new Map()
const kept = new Map() // outputs which stay here: the decoder's cache, fed back in each step

/** Fetch with byte progress, kept in the Cache API so that it downloads once. */
export async function cached(url, onBytes = () => {}) {
  let cache, hit
  try {
    cache = await globalThis.caches?.open('analyse-musicale-omr-v1')
    hit = await cache?.match(url)
  } catch {}
  if (hit) return hit.arrayBuffer()
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  const saving = cache?.put(url, res.clone()).catch(() => {})
  let done = 0
  const stream = res.body?.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      onBytes(done += chunk.byteLength)
      controller.enqueue(chunk)
    },
  }))
  try {
    return await (stream ? new Response(stream) : res).arrayBuffer()
  } finally {
    await saving
  }
}

/** Configure the runtime. Models are opened only when their inference phase begins. */
export async function load(base, onProgress) {
  assetBase = base
  reportProgress = onProgress
  ort = await import(/* @vite-ignore */ ORT + 'ort.wasm.min.mjs')
  ort.env.wasm.wasmPaths = {
    mjs: new URL('../vendor/onnxruntime/ort-wasm-simd-threaded.mjs', import.meta.url).href,
    wasm: `${ORT}ort-wasm-simd-threaded.wasm`,
  }
  ort.env.wasm.numThreads = 1
}

async function openModel(path) {
  const name = MODELS.find(model => path.includes(model))
  const nextPhase = name === 'segnet' ? 'segmentation' : 'notation'
  if (phase !== nextPhase) {
    for (const tensor of kept.values()) tensor.dispose()
    kept.clear()
    for (const model of Object.keys(sessions)) {
      await sessions[model].release()
      delete sessions[model]
    }
    phase = nextPhase
  }
  if (!sessions[name]) {
    const bytes = await cached(`${assetBase}models/${name}.onnx`, (got) => {
      downloads.set(name, got)
      reportProgress([...downloads.values()].reduce((sum, size) => sum + size, 0))
    })
    downloads.set(name, bytes.byteLength)
    sessions[name] = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
      enableCpuMemArena: false,
      enableMemPattern: false,
      extra: { session: { disable_prepacking: '1' } },
    })
  }
  return sessions[name]
}

/** Input and output names of the model stored at `path` (as homr names its files). */
export async function names(path) {
  const {inputNames,outputNames}=await openModel(path)
  return { inputs: inputNames, outputs: outputNames }
}

/**
 * Run a model. feeds: {input: {type, dims, data} | {keep: name of an output kept earlier}}.
 * Returns {output: {type, dims, data}} for the wanted outputs, except "cache_out…" ones,
 * which are kept here under their name.
 */
export async function run(path, feeds, wanted) {
  const session=await openModel(path)
  const inputs = {}
  for (const [name, feed] of Object.entries(feeds))
    inputs[name] = feed.keep ? kept.get(`${path}/${feed.keep}`) : new ort.Tensor(feed.type, feed.data, feed.dims)
  const results = await session.run(inputs, wanted)
  const out = {}
  for (const name of wanted) {
    if (name.startsWith('cache_out')) {
      const key=`${path}/${name}`
      if (kept.get(key) !== results[name]) kept.get(key)?.dispose()
      kept.set(key, results[name])
    }
    else out[name] = { type: results[name].type, dims: results[name].dims, data: results[name].data }
  }
  return out
}
