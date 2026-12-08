import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const panel=readFileSync(new URL('../test/task2-panel.js',import.meta.url),'utf8');
const served=readFileSync(new URL('../test/task2-panel-sidebar-only-20261107.js',import.meta.url),'utf8');
assert.equal(panel,served);
const source=panel.slice(panel.indexOf(' function renderAssignmentHistory(d)'),panel.indexOf(' function departurePlans(detail)'));
const escLine=panel.split('\n').find(l=>l.startsWith(' const esc='));
const readonlyLine=panel.split('\n').find(l=>l.startsWith(' const readonly='));
const context={};
runInNewContext(escLine+'\n'+readonlyLine+'\nconst fmt=v=>String(v??"—");\n'+source+'\nglobalThis.render=renderAssignmentHistory;',context);
const prior={awardId:'old',roundId:'round-A',state:{award_id:'old',carrier_login:'previous-carrier',status:'in_progress'},route:{last_location:'<script>bad</script>',total_km:800},booking:{request_number:'old-number',amount:1500,currency:'USD'},registration:'TR-26-321'};
const data={role:'owner',shipment:{award_id:'current'},archivedAssignments:[{detail:prior},{detail:{...prior,awardId:'current',state:{award_id:'current',carrier_login:'CURRENT-NOT-HISTORY'}}}]};
test('Owner card shows only previous assignment with escaped text, no mutation controls',()=>{
 const html=context.render(data);
 assert.match(html,/data-t2-assignment-history/);
 assert.match(html,/previous-carrier/);
 assert.match(html,/TR-26-321/);
 assert.match(html,/1500 USD/);
 assert.match(html,/&lt;script&gt;bad&lt;\/script&gt;/);
 assert.doesNotMatch(html,/<script>|<form|data-t2-action|CURRENT-NOT-HISTORY/);
 assert.match(panel,/html\+=renderAssignmentHistory\(d\);\s*if\(!started\)/);
});
test('Other roles and invalid archive identities never render history',()=>{
 for(const role of ['carrier','logistic','ved','supplier','admin',undefined])assert.equal(context.render({...data,role}),"");
 assert.equal(context.render({...data,archivedAssignments:[]}),"");
 assert.equal(context.render({...data,archivedAssignments:[{detail:{...prior,state:{award_id:'foreign'}}}]}),"");
});
