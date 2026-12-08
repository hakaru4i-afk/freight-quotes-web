import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
for(const file of ['app.js','test/app.js']){
 const s=readFileSync(new URL('../'+file,import.meta.url),'utf8');
 test(file+' sends one optional document and reason',()=>{
  assert.equal(s.split('action:"unlock",login:d,documentType:T.get("documentType"),documentId:T.get("documentId"),reason:T.get("reason")').length,2);
  assert.ok(!s.includes('action:"unlock",login:d,guaranteeId:'));
 });
 test(file+' form has ten choices and no mandatory evidence or minimum reason',()=>{
  const i=s.indexOf('name:"documentType"'),start=s.lastIndexOf('o("form",{onSubmit:E',i),end=s.indexOf('r("button",{className:"btn",disabled:b',i);
  assert.ok(start>0&&end>i);
  const form=s.slice(start,end);
  for(const value of ['','guarantee_letter','explanation_letter','violation_resolution','corrective_action_plan','obligations_completed','loss_compensation','claim_settlement','resume_cooperation','other'])assert.ok(form.includes('value:'+JSON.stringify(value)));
  assert.match(form,/name:"documentId",defaultValue:""/);
  assert.match(form,/name:"reason",defaultValue:"Возобновить сотрудничество по решению Владельца"/);
  assert.doesNotMatch(form,/required:!0|minLength:|name:"guarantee"|name:"result"/);
 });
}
