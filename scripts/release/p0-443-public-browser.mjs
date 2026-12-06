import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const root='https://hakaru4i-afk.github.io/freight-quotes-web/';
const redact=s=>String(s).replace(/(?:Bearer\s+|eyJ)[A-Za-z0-9._-]{16,}/gi,'[redacted]').slice(0,500);
const safeUrl=v=>{try{const u=new URL(v);return u.origin+u.pathname;}catch{return '[invalid URL]';}};
const browser=await chromium.launch({headless:true});
try{
 const result=[];
 for(const mode of ['desktop','mobile']){
  const context=await browser.newContext({viewport:mode==='desktop'?{width:1366,height:768}:{width:390,height:844},isMobile:mode==='mobile',serviceWorkers:'block'});
  try{
   const page=await context.newPage(), failures=[],errors=[],requests=[];
   page.on('requestfailed',r=>failures.push({url:safeUrl(r.url()),kind:r.resourceType(),reason:redact(r.failure()?.errorText)}));
   page.on('pageerror',e=>errors.push(redact(e.message)));
   page.on('console',m=>{if(m.type()==='error')errors.push(redact(m.text()));});
   page.on('response',r=>{if(['document','script','stylesheet','fetch','xhr'].includes(r.request().resourceType()))requests.push({url:safeUrl(r.url()),status:r.status(),type:r.request().resourceType()});});
   let navigation=null;try{navigation=(await page.goto(root,{waitUntil:'domcontentloaded',timeout:45000}))?.status();}catch(e){errors.push(redact(e.message));}
   const checkpoints=[];
   const started=Date.now();
   for(const target of [0,5000,15000,30000,45000]){
    const remaining=target-(Date.now()-started);if(remaining>0)await page.waitForTimeout(remaining);
    const snapshot=await page.evaluate(()=>({rootText:document.querySelector('#root')?.innerText.trim().length??0,login:!!document.querySelector('input[type=password]'),readyState:document.readyState,loading:/загружа|проверя|loading/i.test(document.querySelector('#root')?.innerText||''),accessError:/сервер отвечает|не удалось|ошибка/i.test(document.querySelector('#root')?.innerText||'')})).catch(()=>({rootText:0,login:false}));
    checkpoints.push({elapsed:Date.now()-started,...snapshot});
    if(snapshot.login)break;
   }
   const rendered=await page.evaluate(()=>({rootText:document.querySelector('#root')?.innerText.trim().length??0,login:!!document.querySelector('input[type=password]'),title:document.title})).catch(()=>({rootText:0,login:false}));
   result.push({mode,navigation,rendered,checkpoints,failures,errors,requests});
  }finally{await context.close();}
 }
 console.log('FQ443_PUBLIC_BROWSER '+JSON.stringify(result));
 assert.ok(result.every(r=>r.navigation===200&&r.rendered.rootText>0&&r.rendered.login),'PUBLIC_BROWSER_RENDER_FAILED');
}finally{await browser.close();}
