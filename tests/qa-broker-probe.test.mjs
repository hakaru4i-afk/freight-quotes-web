import test from 'node:test';
import assert from 'node:assert/strict';
import { intent, probe } from './qa-broker-probe.mjs';
const digest='a'.repeat(64), repo='hakaru4i-afk/freight-quotes-web';
const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:repo,
 GITHUB_REF:'refs/heads/main',GITHUB_WORKFLOW_REF:repo+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',
 GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_RUN_ID:'10',
 GITHUB_RUN_ATTEMPT:'1',ACTIONS_ID_TOKEN_REQUEST_URL:'https://pipelines.actions.githubusercontent.com/token',
 ACTIONS_ID_TOKEN_REQUEST_TOKEN:'fixture',SUPABASE_ACCESS_TOKEN:'fixture',FREIGHT_QA_BROKER_WINDOW:'10:'+digest+':eu-central-1'};
const input=(phase='normal',rev=10)=>({inputs:{diagnostic_mode:'broker_probe',broker_proof:rev+':'+digest+':'+phase}});
function model(o={}){
 let closed=false;const calls=[];
 const transport=async(u,x)=>{
   const url=new URL(u);
   if(url.pathname.startsWith('/functions/v1/freight-api-qa-rc20261110/')){
     assert.equal(url.searchParams.get('forceFunctionRegion'),'eu-central-1');
     assert.equal(x.redirect,'error');
   }
   const reply=(status,data)=>({status,json:async()=>data,headers:new Map([['sb-request-id','fixture-request-id-123'],['x-sb-edge-region',o.wrongRegion?'us-east-1':'eu-central-1']])});
   if(url.hostname==='api.supabase.com')return reply(200,{slug:'freight-qa-credential-broker',version:o.version??10,
    ezbr_sha256:digest,status:'ACTIVE',verify_jwt:false});
   if(url.hostname.endsWith('.actions.githubusercontent.com'))return reply(200,{value:'fixture'});
   if(url.pathname.includes('/api/backup-maintenance'))return reply(200,{protocol:'freight-backup-admission-v1',maintenance:!!o.blocked});
   if(url.pathname.endsWith('freight-qa-credential-broker')){
     const {action,actor}=JSON.parse(x.body);assert.equal(actor,'carrierA');calls.push(action);
     if(o.blocked) return o.ignoresBarrier ? reply(409,{error:'QA_LEASE_MISMATCH'}) : reply(503,{code:'BACKUP_MAINTENANCE'});
     if(action==='finish'){
       if(o.cleanupFails)return reply(409,{});
       closed=true;return reply(200,{ok:true,closed:true});
     }
     if(o.timeout)throw Error('SIMULATED_TRANSPORT_LOSS');
     return reply(200,{ok:true,login:'rc20261110-carriera',prefix:'CARRIER_A',password:o.bad?'bad':digest});
   }
   if(url.pathname.endsWith('/api/auth'))return reply(200,{sessionToken:digest});
   if(url.pathname.endsWith('/api/session'))return reply(200,closed&&!o.unrevoked?{authenticated:false,role:null}:{authenticated:true,role:'carrier'});
   throw Error('UNEXPECTED_ROUTE');
 };
 return {transport,calls};
}
test('normal issue/login/finish/readback',async()=>{const m=model();assert.equal(await probe(env,input(),m.transport),'BROKER_LIFECYCLE_OBSERVED_PENDING_PROVIDER_AND_DB_READBACK');assert.deepEqual(m.calls,['issue','finish']);});
test('blocked probe requires maintenance and specific 503',async()=>{const m=model({blocked:true});assert.equal(await probe(env,input('blocked'),m.transport),'BROKER_503_OBSERVED_PENDING_PROVIDER_AND_DB_READBACK');assert.deepEqual(m.calls,['finish']);});
test('barrier ignored fails with QA kept closed',async()=>{const m=model({blocked:true,ignoresBarrier:true});await assert.rejects(probe(env,input('blocked'),m.transport),/BARRIER_FAILED_KEEP_QA_CLOSED/);});
test('lost issue response still calls finish and does not PASS',async()=>{const m=model({timeout:true});await assert.rejects(probe(env,input(),m.transport),/SIMULATED_TRANSPORT_LOSS/);assert.deepEqual(m.calls,['issue','finish']);});
test('invalid issue response still calls finish',async()=>{const m=model({bad:true});await assert.rejects(probe(env,input(),m.transport),/ISSUE_REJECTED/);assert.deepEqual(m.calls,['issue','finish']);});
test('cleanup mismatch fails closed',async()=>{const m=model({cleanupFails:true});await assert.rejects(probe(env,input(),m.transport),/CLEANUP_UNVERIFIED_KEEP_QA_CLOSED/);});
test('session still usable after finish fails closed',async()=>{const m=model({unrevoked:true});await assert.rejects(probe(env,input(),m.transport),/REVOCATION_UNVERIFIED/);});
test('wrong revision never contacts broker',async()=>{const m=model({version:9});await assert.rejects(probe(env,input(),m.transport),/REVISION_MISMATCH/);assert.deepEqual(m.calls,[]);});
test('non-owner, schedule, rerun and mixed input refused',async()=>{const m=model();for(const e of [{GITHUB_ACTOR_ID:'1'},{GITHUB_EVENT_NAME:'schedule'},{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_REF:'refs/heads/topic'}])await assert.rejects(probe({...env,...e},input(),m.transport),/CONTEXT_REJECTED/);await assert.rejects(probe(env,{inputs:{...input().inputs,qa_request:'x'}},m.transport),/INPUT_REJECTED/);assert.deepEqual(m.calls,[]);});

test('closed or wrong window rejects before HTTP',async()=>{const m=model();for(const window of ['', '10:'+digest+':wrong']) await assert.rejects(probe({...env,FREIGHT_QA_BROKER_WINDOW:window},input(),m.transport),/WINDOW_MISMATCH/);assert.deepEqual(m.calls,[]);});
test('intent is run-bound and has no access material',()=>{const record=intent(env,input());assert.equal(record.runId,'10');assert.equal(record.attempt,'1');assert.equal(record.region,'eu-central-1');assert.equal(record.actor,'carrierA');assert.equal(JSON.stringify(record).includes('fixture'),false);});
test('wrong provider region never passes and attempts cleanup',async()=>{const m=model({wrongRegion:true});await assert.rejects(probe(env,input(),m.transport),/CLEANUP_UNVERIFIED_KEEP_QA_CLOSED/);assert.deepEqual(m.calls,['issue','finish','finish','finish']);});
