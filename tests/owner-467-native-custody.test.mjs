import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import test from 'node:test';
import {owner467CustodyInputs,verifyOwner467CustodyProof} from '../scripts/release/owner-467-native-custody.mjs';

const reserve = {reserveRunId:53139999999,nonce:'24c83fe1-8f5f-48eb-8cf7-c4dae44f75b7',requestDigest:'a'.repeat(64)};
const newRunId = 53139999998;
const hashed = data => createHash('sha256').update(data).digest('hex');
const gh = 'https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/';
const api = 'https://api.github.com/repos/hakaru4i-afk/freight-quotes-web/actions/runs/';
const makeAck = runId => {
 const bytes = Buffer.from(JSON.stringify({workflow_run_id:runId,run_url:api+runId,html_url:gh+runId}));
 const responseSha256 = hashed(bytes);
 const custodyProof = createHmac('sha256',reserve.nonce).update(JSON.stringify([
   'freight-owner-467-mac-custody-v1',reserve.reserveRunId,reserve.requestDigest,200,responseSha256
 ])).digest('hex');
 return {httpStatus:200,responseBase64:bytes.toString('base64'),responseSha256,custodyProof};
};
const buildCourier = ack => ({action:'courier',source_run_id:String(reserve.reserveRunId),artifact_id:JSON.stringify(ack),confirmation:'CARRY ORIGINAL OWNER 467 ACK'});

test('recover keeps the four original workflow inputs and requires the pinned restoration', () => {
 const setup = {restorationArtifactId:18216453688,stagingRunId:53139999990,budget:{}};
 const input = {action:'recover',source_run_id:'52694311396',artifact_id:JSON.stringify(setup),confirmation:'RECOVER OWNER 467 IN QA'};
 assert.deepEqual(owner467CustodyInputs('preflight',input),{source:52694311396,...setup});
 for (const change of [{owner_467_ack_payload:''},{artifact_id:'18216453688'},{source_run_id:'52694411412'},
   {confirmation:'DISPATCH OWNER 467 IN QA'},{artifact_id:JSON.stringify({...setup,stagingRunId:52694311396})}]) {
   assert.throws(() => owner467CustodyInputs('reserve',{...input,...change}),/OWNER_467_CUSTODY_(RECOVER_)?INPUT/);
 }
});

test('courier uses artifact_id for exact native bytes without allowing historical success or an added nonce', () => {
 const ack = makeAck(newRunId);
 assert.equal(owner467CustodyInputs('courier',buildCourier(ack)).ack.runId,newRunId);
 for (const previous of [53129616528,52694411412,52694448080,reserve.reserveRunId]) {
   assert.throws(() => owner467CustodyInputs('courier',buildCourier(makeAck(previous))),/COURIER_INPUT/);
 }
 for (const changed of [{nonce:reserve.nonce},{responseSha256:'b'.repeat(64)},{httpStatus:204},{responseBase64:'abc'}]) {
   assert.throws(() => owner467CustodyInputs('courier',buildCourier({...ack,...changed})),/ACK_(INPUT|BYTES)/);
 }
});

test('the custody proof authenticates both the original response and one exact reserve binding', () => {
 const ack = makeAck(newRunId);
 assert.equal(verifyOwner467CustodyProof(ack,reserve),true);
 assert.equal(verifyOwner467CustodyProof({...ack,responseSha256:'b'.repeat(64)},reserve),false);
 assert.equal(verifyOwner467CustodyProof({...ack,custodyProof:'0'},reserve),false);
 assert.equal(verifyOwner467CustodyProof(ack,{...reserve,reserveRunId:53139999997}),false);
 assert.equal(verifyOwner467CustodyProof(ack,{...reserve,requestDigest:'b'.repeat(64)}),false);
});
