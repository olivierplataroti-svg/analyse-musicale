import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('Pages worker supplies shared-memory headers without caching or swallowing network errors',async()=>{
  const handlers={};
  let fetchResult=new Response('music',{headers:{'Content-Type':'application/wasm'}});
  const scope={
    self:{addEventListener:(name,fn)=>handlers[name]=fn},
    fetch:async()=>fetchResult,Headers,Response
  };
  vm.runInNewContext(readFileSync(new URL('../dist/coi-serviceworker.js',import.meta.url),'utf8'),scope);
  let result;
  handlers.fetch({request:{mode:'cors'},respondWith:r=>result=r});
  const response=await result;
  assert.equal(await response.text(),'music');
  assert.equal(response.headers.get('Content-Type'),'application/wasm');
  assert.equal(response.headers.get('Cross-Origin-Opener-Policy'),'same-origin');
  assert.equal(response.headers.get('Cross-Origin-Embedder-Policy'),'require-corp');
  fetchResult={status:0};
  handlers.fetch({request:{mode:'no-cors'},respondWith:r=>result=r});
  assert.equal(await result,fetchResult);
  let intercepted=false;
  handlers.fetch({request:{cache:'only-if-cached',mode:'no-cors'},respondWith:()=>intercepted=true});
  assert.equal(intercepted,false);
});

test('isolation setup stays within the project and avoids reloading a second time',async()=>{
  let registration,reloads=0;
  const source=readFileSync(new URL('../dist/isolation.js',import.meta.url),'utf8');
  const scope={
    isSecureContext:true,crossOriginIsolated:false,
    navigator:{serviceWorker:{controller:{},register:async(...args)=>registration=args}},
    document:{baseURI:'https://example.github.io/analyse-musicale/'},
    sessionStorage:{getItem:()=> '1'},location:{reload:()=>reloads++},URL,console
  };
  vm.runInNewContext(source,scope);
  await scope.musicRuntimeReady;
  assert.equal(registration[0].href,'https://example.github.io/analyse-musicale/coi-serviceworker.js');
  assert.equal(registration[1].scope,'/analyse-musicale/');
  assert.equal(reloads,0);
  registration=null;
  scope.crossOriginIsolated=true;
  vm.runInNewContext(source,scope);
  await scope.musicRuntimeReady;
  assert.equal(registration,null);
});
