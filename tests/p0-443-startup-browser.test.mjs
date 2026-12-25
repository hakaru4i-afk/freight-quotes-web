import {isStage12ReviewedSource,removeExactLine} from './helpers/stage12-reviewed-source.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
// Exact candidate files, entirely simulated API. No live requests, credentials or writes.
const origin='https://hakaru4i-afk.github.io';
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.ttf':'font/ttf'};
// Run the same unchanged startup assertions on the exact contained Stage 12 source.
 // The candidate is a second parent of this draft proof commit, so checkout can
 // use a local detached worktree without a second token or external fetch.
const containedCommit='cd2923d6fc028aefc725080a3963ae4528172289';
const containedTree='658877ab4757c30d140d37fb91b298e88ec80d44';
const repoRoot=resolve('.');
let workDir,containedRoot;
function exactContainedRoot(){
 if(containedRoot)return containedRoot;
 const git=(...args)=>execFileSync('git',['-C',repoRoot,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 assert.equal(git('rev-parse',containedCommit+'^{tree}'),containedTree,'exact reviewed tree');
 git('merge-base','--is-ancestor',containedCommit,'HEAD');
 workDir=mkdtempSync(join(tmpdir(),'fq-stage12-native-'));
 containedRoot=join(workDir,'source');
 git('worktree','add','--detach',containedRoot,containedCommit);
 assert.equal(execFileSync('git',['-C',containedRoot,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),containedCommit);
 return containedRoot;
}
test.after(()=>{
 if(!workDir)return;
 try{
  if(containedRoot)execFileSync('git',['-C',repoRoot,'worktree','remove','--force',containedRoot],{stdio:'ignore'});
 }finally{rmSync(workDir,{recursive:true,force:true});}
});
for(const kind of ['PR','exact-contained-stage12'])for(const env of ['production','staging'])test(kind+' '+env+' startup survives transient access failure, reload and denial',{timeout:120000},async()=>{
 const sourceRoot=kind==='PR'?repoRoot:exactContainedRoot();
 const site=origin+'/freight-quotes-web/'+(env==='staging'?'test/':''),root=resolve(sourceRoot,env==='staging'?'test':'.');
 const host=env==='staging'?'ibclzdkxiozbzmniiygv.supabase.co':'ooclsrndeygojtofuyte.supabase.co';
 const browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
 let owner=false,deny=false,failFirst=true,accessReads=0,unexpected=[],sessionReads=0,previewReads=0;
 const authHeaders={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
 try{
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   const json=(status,body)=>route.fulfill({status,contentType:'application/json',headers:authHeaders,body:JSON.stringify(body)});
   if(u.origin===origin&&u.pathname.startsWith(new URL(site).pathname)){
    const name=decodeURIComponent(u.pathname.slice(new URL(site).pathname.length))||'index.html';
    if(name==='active-runtime-pair.json')return json(200,{environment:env,productionAuthorized:false,fixture:'isolated-browser-no-live-api'});
    const file=resolve(root,name);assert.ok(file.startsWith(root+'/'));
    try{return route.fulfill({status:200,contentType:mime[extname(file)]||'application/octet-stream',body:await readFile(file)});}catch{return route.fulfill({status:404,body:'not found'});}
   }
   if(u.hostname!==host){if(u.hostname.endsWith('supabase.co'))unexpected.push('WRONG_API_HOST');return route.abort();}
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:authHeaders});
   const path=u.pathname.slice(u.pathname.indexOf('/api/'));
   if(req.method()!=='GET')return route.abort();
   if(path==='/api/access'){
    accessReads++;
    if(failFirst){failFirst=false;return json(503,{error:'fixture temporary unavailable'});}
    if(!owner||deny)return json(403,{error:'fixture denied'});
    return json(200,{access:{role:'owner',owner:true,login:'qa-fixture',permissions:['workspace.read','requests.manage','documents.read'],scope:'assigned',tasks:[]},users:[],roles:[],profiles:[],roleProfiles:[]});
   }
   if(path==='/api/session'){sessionReads++;return json(200,{role:owner?'owner':null,authenticated:owner,carrierPolicy:null});}
   if(path==='/api/test-cabinets'){previewReads++;return json(200,{environment:env,presets:[],users:[]});}
   if(path==='/api/data')return json(200,{role:'owner',bids:[],answers:[],selections:[],reports:[],approvals:[],notifications:[],requests:[]});
   if(path==='/api/workload')return json(200,{total:0,requests:0,shipments:0,categories:[],counts:{deliveries:0,incidents:0},items:[]});
   return json(200,{ok:true,role:'owner',items:[],tasks:[],users:[],rows:[],rounds:[],responses:[],events:[]});
  });
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  for(let iteration=0;iteration<3;iteration++){
   accessReads=0;failFirst=true;
   if(iteration===0)await page.goto(site,{waitUntil:'domcontentloaded'});else await page.reload({waitUntil:'domcontentloaded'});
   await page.locator('input[type=password]').first().waitFor({state:'visible',timeout:15000});
   assert.equal(accessReads,2,'temporary failure gets one retry; anonymous denial is terminal for this poll');
   assert.equal(await page.locator('.cabinet-sidebar').count(),0);
  }
  owner=true;failFirst=true;accessReads=0;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('.cabinet-sidebar').first().waitFor({state:'visible',timeout:15000});
  assert.equal(accessReads,2);
  deny=true;
  const manualRefresh=kind==='exact-contained-stage12'||env==='staging'||isStage12ReviewedSource();
  if(!manualRefresh){
   // Published root remains unchanged until protected promotion.
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  }else{
   await page.evaluate(()=>{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));});
   await page.waitForTimeout(250);
   assert.equal(accessReads,2,'focus and visibility must not issue access reads');
   accessReads=0;previewReads=0;failFirst=false;
   await page.reload({waitUntil:'domcontentloaded'});
  }
  const denial=page.locator('#root [role=alert]').filter({hasText:/Права доступа не подтверждены/}).first();
  try{await denial.waitFor({state:'visible',timeout:15000});}catch(error){
   const state=await page.evaluate(()=>({hash:location.hash,rootText:document.querySelector('#root')?.textContent?.slice(0,350),alert:[...document.querySelectorAll('#root [role=alert]')].map(e=>({text:e.textContent?.slice(0,200),visible:!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)})),sidebar:document.querySelectorAll('.cabinet-sidebar').length,accessIsNull:window.freightAccess===null,lang:document.documentElement.lang}));
   throw Error('EXPLICIT_DENIAL_NOT_VISIBLE '+JSON.stringify({env,accessReads,sessionReads,state,errors:errors.slice(0,3)})+' '+error.message);
  }
  if(manualRefresh){assert.equal(accessReads,1,'explicit reload sees the terminal access denial without retry');assert.equal(previewReads,0,'denied access cannot read Owner preview cabinets');}
  assert.equal(await page.locator('.cabinet-sidebar').count(),0,'denied access must not mount authenticated workspace');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await context.close();await browser.close();}
});
