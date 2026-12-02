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
