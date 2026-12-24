import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isStage12ReviewedSource,reviewedSource,removeExactLine} from './helpers/stage12-reviewed-source.mjs';
test('legacy root cannot activate the reviewed candidate condition',()=>assert.equal(isStage12ReviewedSource(()=>Buffer.from('historical root')),false));
test('reviewed source requires every exact candidate and historical file, with no ability to accept an altered non-app file',()=>{
 assert.equal(isStage12ReviewedSource(),true,'Exact candidate fixture required');
 for(const path of Object.keys(reviewedSource).filter(p=>p!=='app.js')){
  assert.throws(()=>isStage12ReviewedSource(p=>p===path?Buffer.from('altered bytes'):readFileSync(p)),/UNREVIEWED_STAGE12_SOURCE/);
 }
});
test('reviewed delta can remove only one exact line',()=>{
 assert.equal(removeExactLine('a\nb\nc\n','b\n'),'a\nc\n');
 assert.throws(()=>removeExactLine('a\n','b\n'),/REVIEWED_REMOVAL_NOT_UNIQUE/);
 assert.throws(()=>removeExactLine('b\nb\n','b\n'),/REVIEWED_REMOVAL_NOT_UNIQUE/);
});
