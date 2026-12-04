import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
const source=readFileSync('test/owner-team-users-20261117.js','utf8');
async function fixture(browser,{role='owner',version=1,actualRole='owner'}={}){
 const page=await browser.newPage();
 await page.setContent('<html lang="ru"><body><div id="root"><div class="cabinet-app" data-cabinet-role="'+role+'"><div class="cabinet-panel" data-section="team"><section class="card"><h2>Пользователи и права</h2></section></div></div></div></body></html>');
 await page.evaluate(({version,actualRole})=>{
  window.calls=[];
  window.fetch=async(url,options={})=>{
   const path=String(url);window.calls.push([path,options.method||'GET']);
   if(path==='/api/team')return Response.json({creatableRoles:['carrier']});
   if(path==='/api/session?owner-check=1')return Response.json({role:actualRole,authenticated:true});
   if(path==='/api/test-cabinets')return Response.json({carrierDiagnosticVersion:version,users:[{login:'a',name:'Carrier A',role:'carrier'},{login:'b',name:'Carrier B',role:'carrier'},{login:'c',name:'Carrier C',role:'carrier'},{login:'supplier',name:'Supplier',role:'supplier'}]});
   const login=new URL(path,'https://fixture.invalid').searchParams.get('login');
   if(login==='a')return Response.json({diagnosticVersion:1,login,mode:'owner-preview-rollback',status:'PASS',checks:{session:{result:'PASS'},access:{result:'PASS'},workspace:{result:'PASS',orders:40,bids:19,score:79},request:{result:'PASS'},shipments:{result:'PASS',count:2}}});
   if(login==='b')return Response.json({diagnosticVersion:1,login,mode:'owner-preview-rollback',status:'RESTRICTED',checks:{session:{result:'PASS'},access:{result:'PASS'},workspace:{result:'RESTRICTED',status:403,score:50}}});
   return Response.json({diagnosticVersion:1,login,mode:'owner-preview-rollback',status:'PASS',checks:{workspace:{result:'PASS'}}});
  };
 },{version,actualRole});
 await page.addScriptTag({content:source});
 return page;
}
test('owner button uses server catalog, GET only, renders counts and never counts incomplete results as PASS',async()=>{
 const browser=await chromium.launch();try{
 const page=await fixture(browser);
 await page.locator('[data-owner-carrier-diagnostic]').click();
 await page.getByText(/Проверено 3\/3/).waitFor();
 assert.equal(await page.locator('[data-diagnostic-carrier]').count(),3);
 assert.equal(await page.locator('[data-result="PASS"]').count(),1);
 assert.equal(await page.locator('[data-result="RESTRICTED"]').count(),1);
 assert.equal(await page.locator('[data-result="FAIL"]').count(),1);
 assert.match(await page.locator('[data-diagnostic-carrier]').first().innerText(),/Заявки: 40/);
 const calls=await page.evaluate(()=>window.calls);
 assert.ok(calls.every(c=>c[1]==='GET'));
 assert.equal(calls.filter(c=>c[0].includes('carrier-diagnostic=1')).length,3);
 assert.ok(!calls.some(c=>c[0].includes('login=supplier')));
 await page.getByRole('button',{name:'Закрыть',exact:true}).click();
 assert.equal(await page.locator('[data-carrier-diagnostic]').count(),0);
 }finally{await browser.close();}
});
test('old backend and incorrect actual identity fail closed without diagnostic requests',async()=>{
 const browser=await chromium.launch();try{
 for(const options of [{version:0},{actualRole:'carrier'}]){
  const page=await fixture(browser,options);await page.locator('[data-owner-carrier-diagnostic]').click();
  await page.getByText(options.version===0?'Безопасная диагностика ещё не подключена к этому API.':/OWNER_ONLY/).waitFor();
  assert.ok(!(await page.evaluate(()=>window.calls)).some(c=>c[0].includes('carrier-diagnostic=1')));await page.close();
 }
 const other=await fixture(browser,{role:'carrier'});await other.waitForTimeout(100);
 assert.equal(await other.locator('[data-owner-carrier-diagnostic]').count(),0);
 }finally{await browser.close();}
});
