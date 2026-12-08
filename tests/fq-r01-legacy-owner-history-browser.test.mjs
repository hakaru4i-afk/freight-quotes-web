import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const panel=readFileSync(new URL('../test/task2-panel-sidebar-only-20261107.js',import.meta.url),'utf8');
const source=panel.slice(panel.indexOf(' function renderAssignmentHistory(d)'),panel.indexOf(' function departurePlans(detail)'));
const escLine=panel.split('\n').find(l=>l.startsWith(' const esc='));
const fmt=panel.slice(panel.indexOf(' const fmt='),panel.indexOf(' const minskISO='));
const readonlyLine=panel.split('\n').find(l=>l.startsWith(' const readonly='));
const script=escLine+'\n'+fmt+'\n'+readonlyLine+'\n'+source;
const archivedAssignments=[{created_at:'2026-12-01T00:00:00Z',detail:{awardId:'old',roundId:'round-A',state:{award_id:'old',carrier_login:'Previous carrier',status:'in_progress'},registration:'TR-26-321',route:{last_location:'<img src=x onerror=alert(1)>',total_km:800},booking:{amount:1500,currency:'USD'}}}];
for(const viewport of [{width:1366,height:768},{width:390,height:844}])test('Archive component browser '+viewport.width+'px: expand, inspect, roles denied',async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport});
  await page.setContent('<main id="task2-root"></main>');
  await page.addScriptTag({content:script+'\nwindow.showArchive=d=>document.getElementById("task2-root").innerHTML=renderAssignmentHistory(d);'});
  const fixture={role:'owner',shipment:{award_id:'new'},archivedAssignments};
  await page.evaluate(d=>window.showArchive(d),fixture);
  const section=page.locator('[data-t2-assignment-history]');
  assert.equal(await section.count(),1);
  await section.locator('summary').click();
  assert.equal(await section.locator('details').getAttribute('open'),'');
  assert.equal(await section.getByText('TR-26-321',{exact:true}).isVisible(),true);
  assert.equal(await section.getByText('1500 USD',{exact:true}).isVisible(),true);
  assert.equal(await section.locator('img,script,form,button,[data-t2-action]').count(),0);
  for(const role of ['carrier','logistic','supplier']){
   await page.evaluate(d=>window.showArchive(d),{...fixture,role});
   assert.equal(await section.count(),0);
  }
 }finally{await browser.close();}
});
