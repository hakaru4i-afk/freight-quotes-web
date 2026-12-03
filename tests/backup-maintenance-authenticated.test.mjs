import test from 'node:test';
import assert from 'node:assert/strict';
import {leaseQuery, protectedContext, sqlReadOnly} from './backup-maintenance-authenticated.e2e.mjs';

const env = {GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',
 GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_REF:'refs/heads/main',
 GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',
 GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_RUN_ID:'123'};

test('accepts only a manual owner run of the protected main workflow',()=>{
 assert.doesNotThrow(()=>protectedContext(env));
 for (const [k,v] of [['GITHUB_EVENT_NAME','pull_request'],['GITHUB_REF','refs/heads/topic'],
  ['GITHUB_TRIGGERING_ACTOR','bot'],['GITHUB_REPOSITORY','fork/example'],['GITHUB_WORKFLOW_REF','alternate'],
  ['GITHUB_RUN_ID','not-an-id']]) assert.throws(()=>protectedContext({...env,[k]:v}));
});
test('lease never uses write endpoint, acquires only a scoped transaction lock and is bounded',async()=>{
 assert.match(leaseQuery,/pg_try_advisory_xact_lock\(hashtextextended\('freight:backup:maintenance:v1:freight_qa_rc20261110'/);
 assert.match(leaseQuery,/current_setting\('transaction_read_only'\) = 'on'/);
 assert.match(leaseQuery,/CASE WHEN held THEN pg_sleep\(20\)/);
 assert.doesNotMatch(leaseQuery, /pg_advisory_lock\(|\b(UPDATE|DELETE|INSERT)\b/);
 const result = await sqlReadOnly('synthetic-token',leaseQuery,27500, async (url,req)=>{
   assert.equal(url,'https://api.supabase.com/v1/projects/ibclzdkxiozbzmniiygv/database/query/read-only');
   assert.equal(req.method,'POST');
   assert.deepEqual(JSON.parse(req.body),{query:leaseQuery});
   return new Response(JSON.stringify([{held:true}]),{status:201});
 });
 assert.deepEqual(result,[{held:true}]);
});
test('does not continue on a rejected or malformed read-only API response',async()=>{
 await assert.rejects(sqlReadOnly('synthetic-token',leaseQuery,1000,async()=>new Response('{}',{status:403})),/QA_READ_ONLY_CONTROL_HTTP_403/);
 await assert.rejects(sqlReadOnly('synthetic-token',leaseQuery,1000,async()=>new Response('{}',{status:201})),/QA_READ_ONLY_CONTROL_FORMAT/);
});
