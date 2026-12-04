import {createHash} from 'node:crypto';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source=path.join(root,'dist');
const output=path.join(root,'out');
const pages=new Set(['_headers','index.html','manifest.webmanifest','coi-serviceworker.js']);
const files=readdirSync(source,{recursive:true,withFileTypes:true})
  .filter(entry=>entry.isFile())
  .map(entry=>path.relative(source,path.join(entry.parentPath,entry.name)))
  .sort();
const hash=createHash('sha256');
for (const name of files) {
  const contents=readFileSync(path.join(source,name));
  hash.update(name+'\0'+contents.length+'\0').update(contents);
}
const version=hash.digest('hex').slice(0,20);
const prefix='releases/'+version;
const page=readFileSync(path.join(source,'index.html'),'utf8')
  .replace('<head>','<head>\n  <meta name="app-release" content="'+version+'">')
  .replace(/\b(src|href)="([^"]+)"/g,(match,attribute,url)=>
    files.includes(url) && !pages.has(url) ? attribute+'="'+prefix+'/'+url+'"' : match);

// Keep the ES modules, workers and their relative assets at the same release URL.
// The HTML is always revalidated and points to one complete version.
const stage=mkdtempSync(path.join(root,'.site-build-'));
try {
  for (const name of files) {
    if (name==='vendor/pdfjs/cmaps.json.gz') {
      const maps=JSON.parse(gunzipSync(readFileSync(path.join(source,name))));
      const directory=path.join(stage,prefix,'vendor/pdfjs/cmaps');
      mkdirSync(directory,{recursive:true});
      for (const [filename,entry] of Object.entries(maps)) {
        if (filename!=='LICENSE' && !/^[\w-]+\.bcmap$/.test(filename)) throw Error('Nom de ressource PDF non valide');
        const content=Buffer.from(entry.data,'base64');
        if (createHash('sha256').update(content).digest('hex')!==entry.sha256) throw Error('Ressource PDF corrompue : '+filename);
        writeFileSync(path.join(directory,filename),content);
      }
      continue;
    }
    const destination=path.join(stage,pages.has(name)?name:prefix+'/'+name);
    mkdirSync(path.dirname(destination),{recursive:true});
    if (name==='index.html') writeFileSync(destination,page);
    else if (name==='manifest.webmanifest') {
      const manifest=JSON.parse(readFileSync(path.join(source,name),'utf8'));
      manifest.icons=manifest.icons.map(icon=>({...icon,src:prefix+'/'+icon.src}));
      writeFileSync(destination,JSON.stringify(manifest,null,2)+'\n');
    }
    else copyFileSync(path.join(source,name),destination);
  }
  writeFileSync(path.join(stage,'version.json'),JSON.stringify({version})+'\n');
  rmSync(output,{recursive:true,force:true});
  renameSync(stage,output);
} finally {
  rmSync(stage,{recursive:true,force:true});
}
console.log('Version préparée '+version);
