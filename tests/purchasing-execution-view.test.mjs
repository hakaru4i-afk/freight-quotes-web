import test from 'node:test';
import assert from 'node:assert/strict';
import {purchasingExecutionPath,mountPurchasingExecution,purchasingAssignmentPath,purchasingAssignmentForm,mountPurchasingAssignments} from '../test/purchasing-execution-view.mjs';
test('combined filters are encoded and keep individual Bitrix identifiers',()=>{
 assert.equal(purchasingExecutionPath(' WS/1 ','5349'),'/api/purchasing-execution?order=WS%2F1&bitrix=5349');
 assert.equal(purchasingExecutionPath('','5348'),'/api/purchasing-execution?bitrix=5348');
 assert.equal(purchasingExecutionPath(),'/api/purchasing-execution');
});
test('supplier and unrelated roles cannot mount execution view',()=>{
 for(const role of ['supplier','carrier','designer','content','certification',undefined])assert.throws(()=>mountPurchasingExecution(null,{role}),/PURCHASING_CABINET_REQUIRED/);
});

import {readFileSync} from 'node:fs';
test('purchasing sidebar mounts execution without exposing it to suppliers',()=>{
 const app=readFileSync(new URL('../test/app.js',import.meta.url),'utf8');
 const cabinet=app.slice(app.indexOf('function Hm({role:i})'),app.indexOf('var my=en;',app.indexOf('function Hm({role:i})')));
 assert.ok(cabinet.includes('i==="purchasing"&&Ue("workspace.read")&&r("button"'));
 assert.ok(cabinet.includes('(c==="purchasing-execution"||c==="purchasing-assignments")&&i==="purchasing"&&Ue("workspace.read")'));
 assert.ok(app.includes('m.mountPurchasingAssignments:m.mountPurchasingExecution)(target,{role,'));
});

test('supplier assignments use only the scoped purchasing endpoint',()=>{
 assert.equal(purchasingAssignmentPath(),'/api/purchasing-supplier-orders');
 assert.equal(purchasingAssignmentPath('id','a/b'),'/api/purchasing-supplier-orders?id=a%2Fb');
 assert.equal(purchasingAssignmentPath('file','f1'),'/api/purchasing-supplier-orders?file=f1');
 for(const role of ['owner','supplier','carrier','logistic','designer',undefined])assert.throws(()=>mountPurchasingAssignments(null,{role}),/PURCHASING_CABINET_REQUIRED/);
});
test('assignment form keeps idempotency key and rejects invalid files',()=>{
 const key='00000000-0000-4000-8000-000000000001',file=new File(['synthetic fixture'],'proforma.pdf',{type:'application/pdf'});
 const data=purchasingAssignmentForm({order:' WS1 ',supplier:'supplier@example.test',requestId:key,file});
 assert.equal(data.get('action'),'create');assert.equal(data.get('order'),'WS1');assert.equal(data.get('supplier'),'supplier@example.test');assert.equal(data.get('requestId'),key);assert.equal(data.get('file').name,'proforma.pdf');
 assert.throws(()=>purchasingAssignmentForm({order:'WS1',supplier:'s',requestId:key,file:new File(['x'],'bad.exe')}),/INVALID_ASSIGNMENT/);
});
test('purchasing assignments sidebar is gated by purchasing role and workspace permission',()=>{
 const app=readFileSync(new URL('../test/app.js',import.meta.url),'utf8');
 assert.ok(app.includes('i==="purchasing"&&Ue("workspace.read")&&r("button",{type:"button","aria-current":c==="purchasing-assignments"'));
});

import {rfqPath,rfqCommand,mountProcurementRfq} from '../test/procurement-rfq-view.mjs';
test('RFQ UI follows the separate authenticated procurement API and its role contract',()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const create={requestId:id,supplier:'supplier@example.test',title:' Goods ',requirements:' 100 units '};
 assert.equal(rfqPath,'/api/procurement-rfq');
 for(const role of ['owner','purchasing'])assert.deepEqual(rfqCommand(role,'create',create),{action:'create',requestId:id,supplier:create.supplier,title:'Goods',requirements:'100 units'});
 assert.deepEqual(rfqCommand('supplier','respond',{id,proposal:' 100 CNY '}),{action:'respond',id,proposal:'100 CNY'});
 assert.throws(()=>rfqCommand('supplier','create',create),/RFQ_INVALID_ACTION/);
 assert.throws(()=>rfqCommand('purchasing','respond',{id,proposal:'x'}),/RFQ_INVALID_ACTION/);
 for(const role of ['carrier','logistic','designer','content','certification',undefined])assert.throws(()=>mountProcurementRfq(null,{role}),/RFQ_ROLE_REQUIRED/);
 assert.throws(()=>rfqCommand('owner','create',{...create,requestId:'bad'}),/RFQ_INVALID_ACTION/);
 assert.throws(()=>rfqCommand('supplier','respond',{id,proposal:'x'.repeat(5001)}),/RFQ_INVALID_ACTION/);
});
test('RFQ is connected to Owner, purchasing and supplier menus only',()=>{
 const app=readFileSync(new URL('../test/app.js',import.meta.url),'utf8');
 assert.ok(app.includes('["purchasing","supplier"].includes(i)&&Ue("workspace.read")&&r("button",{type:"button","aria-current":c==="procurement-rfq"'));
 assert.ok(app.includes('c==="procurement-rfq"&&["purchasing","supplier"].includes(i)&&Ue("workspace.read")?r(Sh88Rfq,{role:i})'));
 assert.ok(app.includes('y&&w.splice(1,0,{id:"procurement-rfq"'));
 assert.ok(app.includes('i.role==="owner"&&r(Ie,{name:"procurement-rfq",children:r(Sh88Rfq,{role:"owner"})})'));
 assert.ok(app.includes('import("./procurement-rfq-view.mjs?v=adc8a6010330")'));
});
