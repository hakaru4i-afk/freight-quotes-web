// Maintenance is an operational Pages overlay, not a business release.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,readdirSync,lstatSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {digest,site,project} from './locked-release.mjs';
import {captureRoot,rootInventory,stagingInventory,live} from './locked-pages-assets.mjs';
const manifestName='production-release-manifest.json';
const templatePath='scripts/release/maintenance-banner.html';
const safeId=x=>typeof x==='string'&&/^[1-9][0-9]*$/.test(x);
const manifest=files=>JSON.parse(files.get(manifestName));
const entries=m=>[...rootInventory(m),...stagingInventory(m)];
const bytes=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const need=(x,code)=>assert.ok(x,code);
function readDir(dir){
 const files=new Map();
 function walk(prefix){
  for(const name of readdirSync(join(dir,prefix))){
   const p=prefix?prefix+'/'+name:name, stat=lstatSync(join(dir,p));
   need(!stat.isSymbolicLink(),'UNSAFE_SNAPSHOT_LINK');
   if(stat.isDirectory())walk(p);
   else{need(stat.isFile(),'UNSAFE_SNAPSHOT_ENTRY');files.set(p,readFileSync(join(dir,p)));}
  }
 }
 walk('');return files;
}
function writeDir(dir,files){
 mkdirSync(dir);
 for(const [name,value] of files){const path=join(dir,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,value);}
}
export function validateSnapshot(files){
 const m=manifest(files), listed=entries(m);
 const allowed=new Set([manifestName,'.nojekyll',...listed.map(([p])=>p)]);
 need(files.size===allowed.size&&[...files.keys()].every(p=>allowed.has(p)),'SNAPSHOT_INVENTORY_MISMATCH');
 for(const [p,h] of listed)need(files.has(p)&&digest(files.get(p))===h,'SNAPSHOT_DIGEST_MISMATCH:'+p);
 need(files.get('.nojekyll')?.length===0,'NOJEKYLL_INVALID');
 return m;
}
export async function capture(read=live){
 const original=await captureRoot(read), m=manifest(original);
 const list=stagingInventory(m);
 let i=0;
 await Promise.all(Array.from({length:6},async()=>{while(i<list.length){
   const [p,h]=list[i++], data=await read(p);
   need(digest(data)===h,'STAGING_DIGEST_MISMATCH:'+p);original.set(p,data);
 }}));
 need((await read(manifestName)).equals(original.get(manifestName)),'LIVE_PAIR_CHANGED');
 original.set('.nojekyll',Buffer.alloc(0));
 validateSnapshot(original);
 return original;
}
export function makeMaintenance(original,template,runId){
 const base=validateSnapshot(original);
 need(!base.maintenance?.active,'MAINTENANCE_ALREADY_ACTIVE');
 need(safeId(runId),'MAINTENANCE_RUN_ID_INVALID');
 const html=template.toString('utf8');
 need(html.startsWith('<!doctype html>')&&!/<(?:script|iframe|form|object|embed)\b/i.test(html)&&html.includes('Идут технические работы')&&html.includes('Technical maintenance in progress')&&html.includes('系统正在维护中'),'MAINTENANCE_TEMPLATE_INVALID');
 const output=new Map(original), assets={...base.assets};
 for(const [p] of rootInventory(base))if(p.endsWith('.html')){output.set(p,template);assets[p]=digest(template);}
 output.set('404.html',template);assets['404.html']=digest(template);
 const status=JSON.parse(original.get('site-status.json'));
 status.maintenance=true;output.set('site-status.json',bytes(status));assets['site-status.json']=digest(output.get('site-status.json'));
 // The original business version remains published as a maintenance overlay;
 // the actual deployed asset inventory is updated and the state is explicit.
 const next={...base,assets,maintenance:{active:true,runId,originalManifestSha256:digest(original.get(manifestName)),bannerSha256:digest(template)}};
 output.set(manifestName,bytes(next));
 validateSnapshot(output);
 return output;
}
export function verifyRestore(active,original,runId){
 const a=validateSnapshot(active), b=validateSnapshot(original);
 need(safeId(runId)&&a.maintenance?.active===true&&a.maintenance.runId===runId&&!b.maintenance?.active,'MAINTENANCE_RESTORE_SCOPE_MISMATCH');
 need(a.maintenance.originalManifestSha256===digest(original.get(manifestName)),'MAINTENANCE_RESTORE_ORIGINAL_MISMATCH');
 for(const k of ['businessVersion','frontendBuild','frontendSourceCommit','backendSourceCommit','apiFunction','apiDeploymentId'])need(a[k]===b[k],'MAINTENANCE_RESTORE_PAIR_CHANGED:'+k);
 for(const [p,h] of stagingInventory(b))need(a.assets[p]===h,'MAINTENANCE_RESTORE_STAGING_CHANGED:'+p);
 return b;
}
async function checkApi(m){
 need(/^freight-api(?:-release-[a-f0-9]{31,32})?$/.test(m.apiFunction),'RESTORE_API_NAME_INVALID');
 const r=await fetch('https://'+project+'.supabase.co/functions/v1/'+m.apiFunction+'/health',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
 need(r.ok,'RESTORE_API_HEALTH_FAILED');const h=await r.json();
 need(h.ok===true&&h.projectRef===project&&h.environment==='production'&&h.backendSha===m.backendSourceCommit&&h.deploymentId===m.apiDeploymentId,'RESTORE_API_IDENTITY_MISMATCH');
}
async function verifyLive(expected){
 const m=validateSnapshot(expected);
 let ok=false;
 for(let attempt=0;attempt<20;attempt++){
  try{
   const get=p=>live(p,{key:'maintenance-'+process.env.GITHUB_RUN_ID+'-'+attempt});
   need((await get(manifestName)).equals(expected.get(manifestName)),'LIVE_MANIFEST_MISMATCH');
   need((await get('index.html')).equals(expected.get('index.html')),'LIVE_INDEX_MISMATCH');
   if(m.maintenance?.active){
    need((await get('404.html')).equals(expected.get('404.html')),'LIVE_404_MISMATCH');
    for(const p of ['owner/','carrier/','supplier/','maintenance-route-check-'+process.env.GITHUB_RUN_ID]){
     const url=new URL(p,site);url.searchParams.set('maintenance-check',String(attempt));
     const r=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
     need([200,404].includes(r.status)&&digest(Buffer.from(await r.arrayBuffer()))===m.maintenance.bannerSha256,'LIVE_DEEP_ROUTE_MISMATCH:'+p);
    }
   }
   ok=true;break;
  }catch(e){if(attempt===19)throw e;await new Promise(r=>setTimeout(r,5000));}
 }
 need(ok,'LIVE_MAINTENANCE_READBACK_TIMEOUT');
 const actual=await capture();
 need(actual.size===expected.size&&[...expected].every(([p,b])=>actual.get(p)?.equals(b)),'LIVE_COMPLETE_ASSET_READBACK_FAILED');
 console.log('MAINTENANCE_PAGES_READBACK_PASS',JSON.stringify({active:m.maintenance?.active===true,version:m.businessVersion,assets:actual.size,serverOperationsBlocked:false}));
}
async function main(){
 const [mode]=process.argv.slice(2);
 if(mode==='enable'){
   const original=await capture();
   const next=makeMaintenance(original,readFileSync(templatePath),process.env.GITHUB_RUN_ID);
   writeDir('.maintenance-before',original);writeDir('.maintenance-pages',next);
 }else if(mode==='disable'){
   const active=await capture(), original=readDir('.maintenance-original');
   const m=verifyRestore(active,original,process.env.RESTORE_RUN_ID);
   await checkApi(m);
   writeDir('.maintenance-before',active);writeDir('.maintenance-pages',original);
 }else if(mode==='verify'){await verifyLive(readDir('.maintenance-pages'));}
 else if(mode==='verify-before'){await verifyLive(readDir('.maintenance-before'));}
 else if(mode==='check-before'){
   const actual=await capture(), before=readDir('.maintenance-before');
   need(actual.size===before.size&&[...before].every(([p,b])=>actual.get(p)?.equals(b)),'MAINTENANCE_BASELINE_DRIFT');
 }else throw Error('MAINTENANCE_MODE_INVALID');
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))await main();
