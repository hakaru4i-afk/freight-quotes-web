import test from 'node:test';
import assert from 'node:assert/strict';
import {purchasingExecutionPath,mountPurchasingExecution} from '../test/purchasing-execution-view.mjs';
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
 assert.ok(cabinet.includes('c==="purchasing-execution"&&i==="purchasing"&&Ue("workspace.read")'));
 assert.ok(app.includes('m.mountPurchasingExecution(target,{role,'));
});
