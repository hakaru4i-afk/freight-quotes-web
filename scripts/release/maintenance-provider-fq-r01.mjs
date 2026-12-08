// Compile-only preparation for the exact FQ-R01 production cutover.
// Never installs a bundle, changes a schema, publishes Pages or authorizes release.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,lstatSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {readLock,readCurrentSite} from './locked-release.mjs';
const project='ooclsrndeygojtofuyte',api='https://api.supabase.com/v1/projects/'+project+'/functions';
const backendSha='7be5b14eb4f64869f5a754d8428b066a16fa51d0',frontendSha='7216364ccf34c9e79f6e1d0ad4cb02bcd52d08eb';
const validSlug=/^(?:freight-api(?:-release-[a-f0-9]{31,32})?|freight-geo-import)$/;
const need=(ok,code)=>{if(!ok)throw Error(code);};
export function inventory(value){
 const rows=Array.isArray(value)?value:value?.functions;
 need(Array.isArray(rows)&&rows.every(x=>['ACTIVE','REMOVED'].includes(x?.status)),'FQ_R01_PROVIDER_INVENTORY_INVALID');
 const active=rows.filter(x=>x.status==='ACTIVE').sort((a,b)=>a.slug.localeCompare(b.slug,'en'));
 need(active.length>2&&new Set(active.map(x=>x.slug)).size===active.length&&new Set(active.map(x=>x.id)).size===active.length&&active.every(x=>validSlug.test(x.slug)&&typeof x.id==='string'&&Number.isSafeInteger(x.version)&&x.version>0&&/^[a-f0-9]{64}$/.test(x.ezbr_sha256)&&typeof x.verify_jwt==='boolean'&&typeof x.import_map==='boolean')&&active.some(x=>x.slug==='freight-api')&&active.some(x=>x.slug==='freight-geo-import'),'FQ_R01_PROVIDER_SCOPE_UNVERIFIED');
 return active;
}
export const identity=rows=>JSON.stringify(rows.map(x=>[x.slug,x.id,x.version,x.ezbr_sha256,x.status,x.verify_jwt,x.import_map,x.entrypoint_path,x.import_map_path]));
export async function rehearse({list,download,plan,compile,portalFunction,maintenanceSource,fenceSource}){
 const before=inventory(await list());
 need(before.some(x=>x.slug===portalFunction),'FQ_R01_PORTAL_FUNCTION_NOT_ACTIVE');
 const compiled=[];
 try{
  const apis=before.filter(x=>x.slug!=='freight-geo-import');
  const snapshots=[];
  for(const entry of apis)snapshots.push({...entry,files:await download(entry.slug)});
  need(identity(before)===identity(inventory(await list())),'FQ_R01_PROVIDER_PREPARATION_DRIFT');
  const prepared=plan({project,portalFunction,active:before},snapshots,maintenanceSource,fenceSource);
  need(prepared.manifest?.productionAuthorized===false&&prepared.manifest?.geoImportRequiresSeparateBackupProof===true&&prepared.packages.length===apis.length,'FQ_R01_INVALID_CUTOVER_PLAN');
  for(let i=0;i<prepared.packages.length;i+=2){
   const group=await Promise.allSettled(prepared.packages.slice(i,i+2).flatMap(p=>['candidate','rollback'].map(async kind=>{
    const pkg=p[kind];
    need(pkg.name===p.slug&&apis.some(x=>x.slug===p.slug),'FQ_R01_PACKAGE_SCOPE_DRIFT');
    const bundle=await compile(pkg);
    need(/^[a-f0-9]{64}$/.test(bundle),'FQ_R01_COMPILED_DIGEST_INVALID');
    return {slug:p.slug,kind,bundle};
   })));
   const failed=group.find(x=>x.status==='rejected');if(failed)throw failed.reason;
   compiled.push(...group.map(x=>x.value));
  }
  need(compiled.length===apis.length*2,'FQ_R01_COMPILE_INCOMPLETE');
  return {status:'FQ_R01_COMPILE_ONLY_PASS',productionAuthorized:false,liveWrites:0,activeFunctions:before.length,apiFunctions:apis.length,geoImportRequiresSeparateBackupProof:true,inventory:before.map(x=>({slug:x.slug,id:x.id,version:x.version,bundle:x.ezbr_sha256})),compiledBundles:compiled,plan:prepared.manifest};
 }finally{need(identity(before)===identity(inventory(await list())),'FQ_R01_PROVIDER_POSTCHECK_CHANGED');}
}
function downloader(cli,workspace){
 const invoke=args=>spawnSync(cli,args,{cwd:workspace,encoding:'utf8',timeout:45000,maxBuffer:16384});
 need(invoke(['init']).status===0,'FQ_R01_DOWNLOADER_INIT_FAILED');
 const help=invoke(['functions','download','--help']);
 need(help.status===0&&help.stdout.includes('--project-ref')&&help.stdout.includes('--use-api'),'FQ_R01_DOWNLOADER_UNSUPPORTED');
 return slug=>{
  need(validSlug.test(slug)&&slug!=='freight-geo-import','FQ_R01_DOWNLOAD_SCOPE');
  need(invoke(['functions','download',slug,'--project-ref',project,'--use-api']).status===0,'FQ_R01_SOURCE_DOWNLOAD_FAILED:'+slug);
  const files=[];
  const walk=(path,prefix='')=>{for(const entry of readdirSync(path).sort()){
   need(/^[A-Za-z0-9_.-]+$/.test(entry)&&!['.','..'].includes(entry),'FQ_R01_SOURCE_PATH_INVALID');
   const target=join(path,entry),name=prefix+entry,stat=lstatSync(target);
   if(stat.isDirectory())walk(target,name+'/');
   else{need(stat.isFile()&&stat.size<=8*1024*1024,'FQ_R01_SOURCE_FILE_INVALID');files.push({name,content:readFileSync(target,'utf8')});}
  }};
  walk(join(workspace,'supabase','functions',slug));return files;
 };
}
async function main(){
 const [cli,dir,compilerDir,...extra]=process.argv.slice(2),env=process.env;
 need(cli&&dir&&compilerDir&&!extra.length&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='hakaru4i-afk/freight-quotes-web'&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_TRIGGERING_ACTOR==='hakaru4i-afk'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_JOB==='fq-r01-provider-prepare','FQ_R01_PROTECTED_COMPILE_REQUIRED');
 const lock=readLock();need(lock.backendSha===backendSha&&lock.frontendSha===frontendSha,'FQ_R01_PREPARE_LOCK_MISMATCH');
 const source=resolve(dir),git=(...args)=>execFileSync('git',['-C',source,...args],{encoding:'utf8'}).trim();
 need(git('rev-parse','HEAD')===backendSha&&git('status','--porcelain')==='','FQ_R01_PREPARE_SOURCE_MISMATCH');
 const token=env.SUPABASE_ACCESS_TOKEN;need(token,'FQ_R01_PROVIDER_CREDENTIAL_UNAVAILABLE');
 const current=await readCurrentSite();
 need(validSlug.test(current.apiFunction??'')&&current.apiFunction!=='freight-geo-import','FQ_R01_PORTAL_FUNCTION_INVALID');
 const {legacyCutoverPlan}=await import(pathToFileURL(join(source,'scripts/release/fq-r01-legacy-cutover.mjs')).href);
 const compiler=resolve(compilerDir);
 const compilerGit=(...args)=>execFileSync('git',['-C',compiler,...args],{encoding:'utf8'}).trim();
 need(compilerGit('rev-parse','HEAD')==='a2d79dbcb13eb63966f88354361a46d2432a54ac'&&compilerGit('status','--porcelain')==='','FQ_R01_COMPILER_SOURCE_MISMATCH');
 const {bundleOnly}=await import(pathToFileURL(join(compiler,'scripts/release/check-maintenance-provider-bundles.mjs')).href);
 const list=async()=>{const r=await fetch(api,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(60000)});need(r.ok,'FQ_R01_PROVIDER_LIST_HTTP_'+r.status);return r.json();};
 process.umask(0o077);
 const temp=mkdtempSync(join(tmpdir(),'fq-r01-compile-only-'));
 try{
  const result=await rehearse({list,download:downloader(resolve(cli),temp),plan:legacyCutoverPlan,compile:pkg=>bundleOnly(pkg,token),portalFunction:current.apiFunction,maintenanceSource:readFileSync(join(source,'src/transport-application/backup-maintenance.mjs'),'utf8'),fenceSource:readFileSync(join(source,'src/transport-application/fq-r01-legacy-fence.mjs'),'utf8')});
  console.log(JSON.stringify({lock,liveVersion:current.businessVersion,portalFunction:current.apiFunction,...result}));
 }finally{rmSync(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{console.error(/^FQ_R01_[A-Z0-9_]+(?::[a-z0-9-]+)?$/.test(e?.message)?e.message:'FQ_R01_COMPILE_ONLY_FAILED');process.exitCode=1;});
