import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareTenderCarrier} from './helpers/qa-carrier-fixture.mjs';
const login='rc20261110-carrierb',runtime={function:'freight-api-qa-rc20261110'};
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main'};
function setup(score=73,blocked=false){let writes=0;let data={revision:1,policy:{login,score,blocked,tenderEligible:score>=76&&!blocked},corrections:[]};
 const call=async(actor,path,body)=>{assert.equal(actor,'owner');if(!body)return {status:200,data:structuredClone(data)};writes++;assert.equal(path,'/api/service-level');assert.equal(body.login,login);assert.equal(body.expectedRevision,data.revision);assert.equal(body.value,85);data={revision:2,policy:{login,score:85,blocked:false,tenderEligible:true},corrections:[{id:body.requestId,login,action:body.action,value:body.value}]};return {status:200,data:{}};};
 return {args:{actor:'carrierB',login,runtime,env,call},writes:()=>writes};}
test('carrier B score 73 is restored to 85 and confirmed by ledger receipt',async()=>{const c=setup();assert.deepEqual(await prepareTenderCarrier(c.args),{initialScore:73,score:85,tenderEligible:true,adjusted:true});assert.equal(c.writes(),1);assert.equal((await prepareTenderCarrier(c.args)).adjusted,false);assert.equal(c.writes(),1);});
test('refuses production runtime, wrong identity, and sticky blocks',async()=>{const c=setup();await assert.rejects(prepareTenderCarrier({...c.args,runtime:{function:'freight-api'}}));await assert.rejects(prepareTenderCarrier({...c.args,login:'real-carrier'}));assert.equal(c.writes(),0);const d=setup(49,true);await assert.rejects(prepareTenderCarrier(d.args),/STICKY_BLOCK/);assert.equal(d.writes(),0);});
