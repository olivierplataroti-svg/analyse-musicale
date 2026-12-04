import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../out/'+name,import.meta.url),'utf8');

test('HTML, styles, ES modules, workers and assets refer to one cache-safe release',()=>{
  execFileSync(process.execPath,[new URL('../scripts/build.mjs',import.meta.url).pathname]);
  const {version}=JSON.parse(read('version.json'));
  assert.match(version,/^[0-9a-f]{20}$/);
  const html=read('index.html');
  assert(html.includes('name="app-release" content="'+version+'"'));
  const root='releases/'+version+'/';
  for (const asset of ['style.css','app.js','icons/logo-96.png','icons/apple-touch-icon.png','vendor/fflate.js']) {
    assert(html.includes('"'+root+asset+'"'),asset);
  }
  for (const asset of [
    'form.js','music.js','engraving-worker.js','recognition/importer.js','recognition/omr.worker.js',
    'recognition/py/pipeline.py','recognition/prepared/etude-blues-fa.musicxml',
    'vendor/pdfjs/build/pdf.worker.min.mjs','vendor/verovio.wasm'
    ,'vendor/pdfjs/cmaps/78-EUC-H.bcmap','vendor/pdfjs/cmaps/UniJIS-UTF16-H.bcmap'
  ]) {
    assert(existsSync(new URL('../out/'+root+asset,import.meta.url)),asset);
  }
  assert(!existsSync(new URL('../out/app.js',import.meta.url)));
  assert(html.includes('rel="manifest" href="manifest.webmanifest"'));
  const manifest=JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url,'./');
  assert.equal(manifest.scope,'./');
  assert.equal(manifest.name,'Analyse musicale');
  for (const icon of manifest.icons) {
    assert(icon.src.startsWith(root));
    const png=readFileSync(new URL('../out/'+icon.src,import.meta.url));
    assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),icon.sizes);
  }
  assert.match(read('_headers'),/\n\/\n\s+Cache-Control: no-store/);
});
