// Real isolated browser diagnostic. Synthetic task only; never dispatch a production release.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function ownerFastReleaseProbe({page,actor,base,sessions,rec,runtime}){
 assert.equal(actor,'owner');assert.equal(base,'https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110');
 assert.equal(runtime?.activeRuntimePair?.environment,'staging');assert.equal(runtime.activeRuntimePair.productionAuthorized,false);
 const request=async(path,body,as='owner')=>{
  const url=new URL(base+path);url.searchParams.set('forceFunctionRegion','eu-central-1');
  const response=await fetch(url,{method:body?'POST':'GET',headers:{Origin:'https://hakaru4i-afk.github.io',Authorization:'Bearer '+sessions[as],...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(45000)});
  return {status:response.status,data:await response.json()};
 };
 const description='QA_ONLY_FAST_RELEASE_'+process.env.GITHUB_RUN_ID+'_'+process.env.GITHUB_RUN_ATTEMPT+'_'+randomUUID();
 let task;
 const route='/api/portal-feedback';
 const transition=async(status,note='Synthetic isolated QA diagnostic')=>{
  const r=await request(route,{action:'set_status',id:task.id,status,expectedStatus:task.status,note});
  assert.equal(r.status,200);assert.equal(r.data.item?.id,task.id);assert.equal(r.data.item?.status,status);task=r.data.item;
 };
 try{
  const created=await request(route,{action:'create',category:'improvement',description});
  assert.equal(created.status,201);task=created.data.item;
  assert.equal(task.description,description);assert.equal(task.sender_login,'rc20261110-owner');assert.equal(task.status,'sent');
  assert.match(task.id,/^[a-f0-9-]{36}$/i);
  await transition('read');await transition('evaluated');await transition('in_progress');
  const progressPath=route+'?releaseProgress='+encodeURIComponent(task.id);
  const initial=await request(progressPath);
  assert.equal(initial.status,200);assert.equal(initial.data.release?.taskId,task.id);assert.equal(initial.data.release?.status,'not_started');
  assert.notEqual(initial.data.release?.progress,100);
  const foreign=await request(progressPath,undefined,'carrierA');assert.equal(foreign.status,403);
  const prepare={action:'release_update',id:task.id,expectedStatus:'in_progress',prepareExact:true};
  const guarded=await request(route,prepare);
  assert.equal(guarded.status,409);assert.equal(guarded.data.error,'PRODUCTION_RELEASE_ONLY');
  const denied=await request(route,prepare,'carrierA');assert.equal(denied.status,403);
  const responses=[];
  const onResponse=async response=>{
   try{
    const url=new URL(response.url());if(!url.pathname.endsWith('/api/portal-feedback')||url.searchParams.get('releaseProgress')!==task.id)return;
    const body=await response.json();
    responses.push({time:Date.now(),status:response.status(),taskId:body.release?.taskId,state:body.release?.status,progress:body.release?.progress});
   }catch{}
  };
  page.on('response',onResponse);
  try{
   const nav=page.locator('.cabinet-sidebar nav a[href="#portal-feedback"]').first();
   await nav.waitFor({state:'attached',timeout:45000});await nav.evaluate(el=>el.click());
   const root=page.locator('#portal-feedback-root');
   const card=root.locator('[data-pf-id="'+task.id+'"]');
   await card.waitFor({state:'visible',timeout:60000});await card.click();
   const button=root.locator('[data-pf="release-update"]');
   await button.waitFor({state:'visible',timeout:45000});
   assert.equal(await button.isEnabled(),false,'UNACCEPTED_TASK_RELEASE_BUTTON_ENABLED');
   const deadline=Date.now()+85000;
   const repeated=()=>responses.find((event,i)=>i>0&&event.time-responses[0].time>=20000);
   while(!repeated()&&Date.now()<deadline)await page.waitForTimeout(500);
   assert.ok(repeated(),'LIVE_OWNER_POLL_NOT_OBSERVED');
   for(const event of responses){assert.equal(event.status,200);assert.equal(event.taskId,task.id);assert.equal(event.state,'not_started');assert.notEqual(event.progress,100);}
   assert.equal(await button.isEnabled(),false);
   rec.fastReleaseProbe={scope:'STAGING_NEGATIVE_AND_LIVE_POLL',taskId:task.id,observedRequests:responses.length,pollIntervalMs:repeated().time-responses[0].time,buttonDisabled:true,stagingDispatchDenied:true,foreignDenied:true,productionAuthorized:false,positiveProductionDispatchVerified:false};
  }finally{page.off('response',onResponse);}
 }finally{
  if(task?.description===description&&task.sender_login==='rc20261110-owner'&&['sent','read','evaluated','in_progress'].includes(task.status)){
   await transition('denied','Synthetic QA diagnostic closed without publication');
   if(rec.fastReleaseProbe)rec.fastReleaseProbe.fixtureClosed=true;
  }
 }
 assert.equal(rec.fastReleaseProbe?.fixtureClosed,true);
 console.log('QA_FAST_RELEASE_LIVE_GUARD_AND_POLL_PASS',JSON.stringify(rec.fastReleaseProbe));
}
