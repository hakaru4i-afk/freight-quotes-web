// Actual immutable production-root UI, synthetic authenticated API responses.
// No request can reach the real Production or QA backend.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFiles} from '../scripts/release/locked-pages-assets.mjs';
import {p0Frontend,p0Backend,p0Baseline,promoteP0Root} from '../scripts/release/p0-carrier-promotion.mjs';
const source=process.argv[2]||'candidate-web';
const root=promoteP0Root(readFiles(source),{frontendSha:p0Frontend,backendSha:p0Backend},{businessVersion:'SH-01.30.87 v',frontendSourceCommit:p0Baseline,backendSourceCommit:p0Backend});
const origin='https://hakaru4i-afk.github.io',prefix='/freight-quotes-web/';
const login='qa-p0-carrier@example.invalid',token='a'.repeat(64),role='carrier';
const profile={authenticated:true,role,login,email:login,name:'P0 synthetic carrier',permissions:['workspace.read','requests.read','offers.read','offers.submit','service.read']};
const note={id:'p0-note',order_code:'P0-QA-ORDER',round_id:'p0-round',is_current:1,workflow_status:'new',summary:'Synthetic P0 carrier request',origin:'Ningbo',destination:'Minsk',cargo:'QA cargo',created:'2026-12-04T08:00:00Z',deadline:'2027-01-04T17:00',read_at:null,transport:'sea'};
const policy={blocked:false,score:95,mode:'automatic',tenderEligible:true};
const snapshot={role,policy,notifications:[note],bids:[],dashboard:{version:1,items:[],counts:{}}};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
let reads=0,mode='recover',verifiedSession=false;
const page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const mime={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',webp:'image/webp',ico:'image/x-icon',wasm:'application/wasm',gz:'application/gzip',woff2:'font/woff2'};
const cors={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-credentials':'true'};
try{
 await context.addInitScript(({token,origin})=>{if(location.origin===origin&&window.top===window)localStorage.setItem('freight-session-persistent-v1',token)},{token,origin});
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),method=req.method();
  const reply=(status,data)=>route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(data)});
  if(u.hostname==='ooclsrndeygojtofuyte.supabase.co'&&u.pathname.startsWith('/functions/v1/freight-api/')){
   const path=u.pathname.slice('/functions/v1/freight-api'.length);
   if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
   if(method!=='GET')return reply(403,{error:'QA fixture is read-only'});
   if(path==='/api/session'){verifiedSession=true;return reply(200,profile);}
   if(path==='/api/access')return reply(200,{...profile,access:{...profile,owner:false},users:[],profiles:[],roles:[],roleProfiles:[]});
   if(path==='/api/carrier'){
    reads++;
    if(mode==='denied')return reply(403,{error:'P0 synthetic denied',policy:{blocked:true}});
    if(reads===1)return reply(200,{policy,bids:[]});
    return reply(200,snapshot);
   }
   if(path==='/api/workload')return reply(200,{total:0,requests:0,shipments:0,categories:[],counts:{deliveries:0,incidents:0},items:[]});
   return reply(200,{role,items:[],bids:[],answers:[],requests:[],notifications:[],tasks:[],orders:[],rows:[],results:[],total:0});
  }
  if(u.origin===origin&&u.pathname.startsWith(prefix)&&(method==='GET'||method==='HEAD')){
   const name=u.pathname.slice(prefix.length)||'index.html';
   if(name.startsWith('test/'))return route.abort('blockedbyclient');
   const bytes=root.get(name);
   if(!bytes)return route.fulfill({status:404,body:''});
   return route.fulfill({status:200,contentType:mime[name.split('.').at(-1)]||'application/octet-stream',body:bytes});
  }
  return route.abort('blockedbyclient');
 });
 await page.goto(origin+prefix,{waitUntil:'domcontentloaded',timeout:60000});
 await page.locator('[data-cabinet-role="carrier"]').first().waitFor({state:'visible',timeout:60000});
 const nav=page.locator('.cabinet-sidebar nav a[href="#carrier-orders"]').first();
 await nav.waitFor({timeout:30000});await nav.click();
 await page.locator('.carrier-requests').getByText(/P0-QA-ORDER/).first().waitFor({state:'visible',timeout:30000});
 assert.ok(verifiedSession&&reads>=2,'P0_ROOT_RETRY_OR_SESSION_MISSING');
 assert.equal(await page.locator('.cabinet-sidebar nav a[href="#create-request"]').count(),0);
 await page.setViewportSize({width:390,height:844});
 await page.locator('.carrier-requests').getByText(/P0-QA-ORDER/).first().waitFor({state:'visible',timeout:15000});
 mode='denied';await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.getByText('P0 synthetic denied',{exact:true}).first().waitFor({state:'attached',timeout:30000});
 assert.equal(await page.locator('.carrier-requests').getByText(/P0-QA-ORDER/).count(),0,'P0_ROOT_STALE_AUTHORIZED_DATA');
 assert.deepEqual(errors,[],'P0_ROOT_BROWSER_PAGE_ERRORS');
 console.log('P0_ROOT_BROWSER_PASS synthetic session; incomplete payload retry; visible assigned request; mobile; 403 data cleared');
}finally{await context.close();await browser.close();}
