import { spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import path from 'node:path';
import { prefetchAlias } from './prefetch-alias.mjs';

const nextBuild=spawnSync(process.execPath,['node_modules/next/dist/bin/next','build'],{stdio:'inherit',env:process.env,windowsHide:true});
if(nextBuild.status!==0)process.exit(nextBuild.status??1);
const assets={};
async function collect(dir) {
  for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
    const file=path.join(dir,entry.name);
    if(entry.isDirectory())await collect(file);
    else if(entry.isFile()){
      const key='/'+path.relative('out',file).split(path.sep).join('/');
      const bytes=(await readFile(file)).toString('base64');assets[key]=bytes;
      // Next's segment prefetch uses a flat name for exported page segments, nested pages included.
      const alias=prefetchAlias(key);
      if(alias)assets[alias]=bytes;
    }
    else throw new Error('Static assets must be regular files.');
  }
}
await collect('out');
const crestDirectory=path.join('.sites-runtime','football-logos');
const crestFiles=await readdir(crestDirectory,{withFileTypes:true}).catch(error=>{
  if(error.code==='ENOENT')return [];
  throw error;
});
const footballCrests=Object.fromEntries(await Promise.all(crestFiles.sort((a,b)=>a.name.localeCompare(b.name)).map(async entry=>{
  if(!entry.isFile()||!/^[a-z0-9]{1,60}\.svg$/.test(entry.name))throw new Error(`Invalid club logo filename: ${entry.name}`);
  const bytes=await readFile(path.join(crestDirectory,entry.name));
  const svg=bytes.toString('utf8');
  if(bytes.length>400_000||!/^\s*(?:<\?xml[^?]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b/i.test(svg)||
    /<!DOCTYPE\b|<(?:script|foreignObject|iframe)\b|\son[a-z]+\s*=/i.test(svg))throw new Error(`Invalid club SVG: ${entry.name}`);
  return [entry.name.slice(0,-4),bytes.toString('base64')];
})));
const bundled=await build({entryPoints:['worker/index.mjs'],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',plugins:[{name:'hub-assets',setup(builder){builder.onResolve({filter:/^hub:assets$/},()=>({path:'hub:assets',namespace:'hub'}));builder.onLoad({filter:/.*/,namespace:'hub'},()=>({contents:`export const STATIC_ASSETS=${JSON.stringify(assets)};export const FOOTBALL_CRESTS=${JSON.stringify(footballCrests)};`,loader:'js'}));}}]});
const source=bundled.outputFiles[0].text;
if(Buffer.byteLength(source)>9*1024*1024)throw new Error('Worker exceeds the embedded asset budget.');
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js',source);
await writeFile('dist/.openai/hosting.json',await readFile('.openai/hosting.json'));
console.log(`Worker built with ${Object.keys(assets).length} assets and ${Object.keys(footballCrests).length} private club SVGs (${Math.round(Buffer.byteLength(source)/1024)} KB).`);
