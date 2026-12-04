// Run inference apart from Pyodide. Replies go through the port unless the
// calling worker is waiting synchronously on the shared buffer.
import { load, names, run } from './ort.js'

let flag // Int32Array [done, length of the JSON header]
let bytes // Uint8Array: the header at 0, tensor data from DATA on
const DATA = 1 << 16

function answer(header) {
  const json = new TextEncoder().encode(JSON.stringify(header))
  bytes.set(json)
  Atomics.store(flag, 1, json.length)
  Atomics.store(flag, 0, 1)
  Atomics.notify(flag, 0)
}

self.onmessage = ({ data: { port } }) => (port.onmessage = ({ data }) => handle(data, port))

async function handle(data, port) {
  if (data.op === 'load') {
    if (data.shared) {
      flag = new Int32Array(data.shared, 0, 2)
      bytes = new Uint8Array(data.shared, 8)
    }
    try {
      await load(data.base, (done) => port.postMessage({ done }))
      port.postMessage({ loaded: true })
    } catch (e) {
      port.postMessage({ failed: String(e?.message ?? e) })
    }
    return
  }
  try {
    if (data.op === 'names') {
      const value = await names(data.path)
      if (flag) answer(value)
      else port.postMessage({ value })
      return
    }
    const out = await run(data.path, data.feeds, data.wanted)
    if (!flag) {
      port.postMessage({ value: out })
      return
    }
    let at = DATA
    for (const tensor of Object.values(out)) {
      const raw = new Uint8Array(tensor.data.buffer, tensor.data.byteOffset, tensor.data.byteLength)
      if (at + raw.length > bytes.length) throw new Error('result too large for the shared buffer')
      bytes.set(raw, at)
      Object.assign(tensor, { data: undefined, at, length: raw.length })
      at += raw.length + (-raw.length & 7) // keep 8-byte alignment
    }
    answer(out)
  } catch (e) {
    const error = String(e?.message ?? e)
    if (flag) answer({ error })
    else port.postMessage({ failed: error })
  }
}
