// Separate diagnostic only. Exact published SH87 bytes + real isolated QA API.
// Never a release receipt or evidence of the exact historical Backend pair.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {captureRoot,live} from '../scripts/release/locked-pages-assets.mjs';
import {fetchWithRetry} from './helpers/fetch-with-retry.mjs';
import {routeLifetime} from './helpers/route-lifetime.mjs';
import {runActors} from './helpers/qa-parallel-actors.mjs';
import {rootIdentity,actors,origin,prefix,verifyRootIdentity,verifyIsolatedRuntime,classifyRootRequest} from './helpers/sh87-root-cabinet-diagnostic.mjs';
const env=process.env;
assert.ok(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='hakaru4i-afk/freight-quotes-web'&&
 env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
 env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_TRIGGERING_ACTOR==='hakaru4i-afk'&&
 env.GITHUB_WORKFLOW_REF==='hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main'&&
 env.PRODUCTION_ROOT_ONLY==='true','PROTECTED_ROOT_DIAGNOSTIC_REQUIRED');
const report={mode:'SH87_PUBLISHED_ROOT_WITH_ATTESTED_ISOLATED_API_DIAGNOSTIC',releaseApproval:false,exactProductionPairAcceptance:false,
 productionBusinessApiAccessed:false,productionBusinessWrites:false,root:rootIdentity,
 runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT,roles:[],startedAt:new Date().toISOString()};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const dir='reports/isolated-rc';await mkdir(dir,{recursive:true});
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',
 css:'text/css; charset=utf-8',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',
 webp:'image/webp',gif:'image/gif',ico:'image/x-icon',wasm:'application/wasm',gz:'application/gzip',woff:'font/woff',
 woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf',txt:'text/plain; charset=utf-8'};
const cors={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,OPTIONS','access-control-allow-credentials':'true'};
let browser;
try{
 const runtime=JSON.parse(await readFile(env.QA_BROWSER_BACKEND_PROOF_FILE,'utf8'));verifyIsolatedRuntime(runtime);
 report.isolatedBackend={sha:runtime.backendSha,version:runtime.version,bundle:runtime.bundle,project:runtime.deployment.project,
  sameSourceAsHistoricalProduction:runtime.backendSha===rootIdentity.backendSourceCommit};
 const sessions=JSON.parse(await readFile(env.QA_SESSIONS_FILE,'utf8'));
 assert.deepEqual(Object.keys(sessions).sort(),Object.keys(actors).sort(),'ROOT_DIAG_SESSION_SET_MISMATCH');
 assert.ok(Object.values(sessions).every(t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t)),'ROOT_DIAG_SESSION_INVALID');
 const published=await captureRoot(),manifestBytes=published.get('production-release-manifest.json');
 verifyRootIdentity(JSON.parse(manifestBytes));report.manifestSha256=sha(manifestBytes);report.verifiedRootAssetCount=published.size-1;
 browser=await chromium.launch({headless:true});
 await runActors(Object.keys(actors),async actor=>{
  const [role,mandatory]=actors[actor],rec={actor,role,status:'RUNNING',viewports:[],apiCalls:[],suppressed:0,blockedMutations:0,pageErrors:0};
  report.roles.push(rec);
  const token=sessions[actor],context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
  let verifiedSession=false;
  const life=routeLifetime(async route=>{
   const req=route.request(),decision=classifyRootRequest(req.url(),req.method());
   if(decision.kind==='mutation'){rec.blockedMutations++;return route.abort('blockedbyclient');}
   if(decision.kind==='suppressed'){rec.suppressed++;return route.abort('blockedbyclient');}
   if(decision.kind==='preflight')return route.fulfill({status:204,headers:cors});
   if(decision.kind==='isolated'){
    const headers=await req.allHeaders();
    assert.ok(!headers['x-freight-preview-login'],'ROOT_DIAG_PREVIEW_HEADER_FORBIDDEN');
    assert.ok(!headers.authorization||headers.authorization==='Bearer '+token,'ROOT_DIAG_WRONG_ACTOR_TOKEN');
    const r=await fetchWithRetry(decision.target,{method:'GET',headers:{Origin:origin,...(headers.authorization?{Authorization:headers.authorization}:{})},redirect:'error',signal:AbortSignal.timeout(30000)});
    const bytes=Buffer.from(await r.arrayBuffer());
    rec.apiCalls.push({path:decision.api,status:r.status});
    if(decision.api==='/api/session'&&r.status===200&&headers.authorization){
     const profile=JSON.parse(bytes.toString('utf8'));
     assert.equal(profile.role,role,'ROOT_DIAG_BACKEND_ROLE_MISMATCH');
     assert.equal(profile.authenticated,true,'ROOT_DIAG_BACKEND_NOT_AUTHENTICATED');
     verifiedSession=true;
    }
    const h=Object.fromEntries(r.headers);for(const k of ['content-encoding','content-length','set-cookie'])delete h[k];
    return route.fulfill({status:r.status,headers:{...h,...cors},body:bytes});
   }
   if(decision.kind==='asset'){
    const bytes=published.get(decision.name),type=mime[decision.name.split('.').at(-1).toLowerCase()];
    assert.ok(bytes&&type,'ROOT_DIAG_UNVERIFIED_ASSET');
    return route.fulfill({status:200,contentType:type,body:bytes});
   }
   if(decision.kind==='local')return route.continue();
   return route.abort('blockedbyclient');
  });
  let error;
  try{
   await context.addInitScript(({token,origin})=>{if(location.origin===origin&&window.top===window)localStorage.setItem('freight-session-persistent-v1',token)},{token,origin});
   await context.route('**/*',life.routeHandler);
   const page=await context.newPage();page.on('pageerror',()=>rec.pageErrors++);
   await page.goto(origin+prefix,{waitUntil:'domcontentloaded',timeout:60000});
   await page.locator('[data-cabinet-role="'+role+'"]').first().waitFor({state:'visible',timeout:60000});
   await page.getByText(/^(Выйти|Sign out|退出)$/).first().waitFor({state:'attached',timeout:30000});
   for(const [lang,label] of [['ru','Русский'],['en','English'],['zh','中文']]){
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:label,exact:true}).first().click({timeout:30000});
    await page.waitForFunction(l=>document.documentElement.lang.startsWith(l),lang,{timeout:30000});
    for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
     await page.setViewportSize(viewport);await page.waitForTimeout(750);
     const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
      text:document.body.innerText.length,role:document.querySelector('[data-cabinet-role]')?.getAttribute('data-cabinet-role')}));
     rec.viewports.push({lang,...viewport,...layout});
     assert.equal(layout.role,role,'ROOT_DIAG_UI_ROLE_MISMATCH');
     assert.ok(layout.text>100,'ROOT_DIAG_BLANK_CABINET');
     assert.ok(layout.scroll<=viewport.width+4,'ROOT_DIAG_HORIZONTAL_OVERFLOW');
    }
   }
   if(role!=='owner')assert.equal(await page.locator('.cabinet-sidebar nav a[href="#create-request"]').count(),0,'ROOT_DIAG_OWNER_CONTROL_LEAK');
   assert.equal(await page.getByText('Не удалось открыть раздел',{exact:true}).count(),0,'ROOT_DIAG_RENDER_BOUNDARY');
  }catch(e){error=e;}
  finally{try{await life.close(()=>context.close());}catch(e){error??=e;}}
  if(!error)try{
   assert.ok(verifiedSession,'ROOT_DIAG_SESSION_NOT_VERIFIED');
   assert.ok(rec.apiCalls.some(x=>x.path===mandatory&&x.status===200),'ROOT_DIAG_ROLE_DATA_NOT_VERIFIED');
   assert.equal(rec.apiCalls.filter(x=>x.status>=500).length,0,'ROOT_DIAG_SERVER_FAILURE');
   assert.equal(rec.pageErrors,0,'ROOT_DIAG_PAGE_ERROR');
   assert.equal(rec.blockedMutations,0,'ROOT_DIAG_UNEXPECTED_MUTATION');
   assert.equal(rec.viewports.length,6,'ROOT_DIAG_INCOMPLETE_VIEWPORTS');
  }catch(e){error=e;}
  if(error){
   rec.status='FAIL';rec.error=/^ROOT_DIAG_[A-Z_]+$/.test(error.message)?error.message:error.name==='TimeoutError'?'BROWSER_TIMEOUT':'BROWSER_OR_TRANSPORT_FAILURE';
   console.log('SH87_ROOT_CABINET_FAIL',actor,rec.error);throw Error(rec.error);
  }
  rec.status='PASS';console.log('SH87_ROOT_CABINET_PASS',actor);
 },{concurrency:2});
 assert.ok((await live('production-release-manifest.json')).equals(manifestBytes),'ROOT_DIAG_MANIFEST_CHANGED');
 assert.equal(report.roles.filter(r=>r.status==='PASS').length,11,'ROOT_DIAG_INCOMPLETE_ROLES');
 report.result='PASS_DIAGNOSTIC_ONLY';
}finally{
 if(browser)await browser.close();
 report.completedAt=new Date().toISOString();report.result??='FAIL_OR_BLOCKED';
 await writeFile(dir+'/sh87-root-cabinet-diagnostic.json',JSON.stringify(report,null,2)+'\n');
}
