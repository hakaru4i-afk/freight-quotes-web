import{fetchComplete}from'./helpers/real-http-response.mjs';
// Called only by the authenticated isolated browser harness. No response fixtures.
import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {writeFile,readFile} from 'node:fs/promises';
const digest=b=>createHash('sha256').update(b).digest('hex');
export async function alignmentScenarios({page,actor,base,sessions,rec,report,createPublicPage}){
 const api=async(path,{method='GET',body,as=actor}={})=>{const start=performance.now();let phase='headers',status=null;try{const r=await fetchComplete(base+path+(path.includes('?')?'&':'?')+'forceFunctionRegion=eu-central-1',{method,headers:{Origin:'https://hakaru4i-afk.github.io',...(as?{Authorization:'Bearer '+sessions[as]}:{}),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(45000)},r=>{phase='body';status=r.status;});report.calls.push({actor:as||'anonymous',path,method,status:r.status,durationMs:Math.round(performance.now()-start)});return r;}catch(e){report.calls.push({actor:as||'anonymous',path,method,status,durationMs:Math.round(performance.now()-start),transportPhase:phase,transportError:e.name});throw e;}};
 const classificationProof=process.env.QA_TASK25_ROUTE==='true'&&process.env.TASK25_RETRY_FROM==='49020144603';
 if(classificationProof){
  // The earlier matrix saw Owner GETs before APPLY. Recheck the affected path
  // inside the existing groups, not by repeating all eleven cabinets.
  const path='/api/owner-register-execution?register=remarks';
  const response=await api(path);
  const result=await response.json();
  if(actor==='owner'){
   assert.equal(response.status,200);assert.equal(result.ok,true);
   const {cabinetMatrix,withCabinetViewRestored}=await import('./alignment-cabinet-matrix.mjs');
   const matrix={};
    await withCabinetViewRestored(page,()=>cabinetMatrix({page,actor,rec:matrix,classificationOnly:true}));
   rec.classificationReadback={ownerGet:200,matrix:matrix.cabinetMatrix};
  }else{
   assert.equal(response.status,403);assert.equal(result.error,'OWNER_ONLY');
   rec.classificationReadback={denied:403};
  }
 }
 const privateState=(process.env.QA_SCENARIO_STATE_DIR||'/tmp/freight-rc20261110-private')+'/sh50-state.json';
 if(actor!=='owner'){
  for(const path of ['/api/engineering-registers?name=updates','/api/partner-inquiries','/api/process-models']){const r=await api(path);assert.equal(r.status,403);assert.ok((await r.text()).length<250);}
  const state=JSON.parse(await readFile(privateState,'utf8'));assert.equal((await api('/api/partner-inquiries/attachments/'+state.attachment)).status,403);
  assert.equal((await api('/api/process-models',{method:'POST',body:{action:'activate'}})).status,403);rec.alignment={privateArchivesDenied:true,cooperationDenied:true,attachmentDenied:true,editorDenied:true};return;
 }
 for(const name of ['updates','remarks','developments']){
  await page.locator('[data-ow-register="'+name+'"]').click();await page.locator('#ow-workspace[data-archive-name="'+name+'"][data-archive-ready="true"] #ow-archive-records .ow-work-card').first().waitFor({timeout:45000});
  const response=await api('/api/engineering-registers?name='+name);assert.equal(response.status,200);const data=await response.json();assert.equal(digest(Buffer.from(data.markdown)),data.sha256);assert.ok(data.markdown.length>5000);assert.ok(data.records.length>=4);assert.ok(data.records.every(row=>row.register===name&&row.title&&row.description));const first=data.records.find(row=>!row.historyOnly)||data.records[0];
  const search=page.locator('#ow-workspace input[type=search]');await search.fill(first.title);assert.ok((await page.locator('#ow-archive-records').innerText()).includes(first.title));await search.fill('');
  const filters=page.locator('#ow-workspace .ow-extra-filters');if(!await filters.evaluate(node=>node.open))await filters.locator('summary').click();
  await page.locator('[data-archive-filter=role]').selectOption('owner');assert.ok(await page.locator('#ow-archive-records .ow-work-card').count());await page.locator('[data-archive-filter=role]').selectOption('');await page.locator('[data-archive-filter=version]').selectOption(first.version);assert.ok(await page.locator('#ow-archive-records .ow-work-card').count());await page.locator('[data-archive-filter=version]').selectOption('');
  assert.equal((await api('/api/engineering-registers?name='+name+'&expectedSha=obsolete')).status,409);
 }
 // Check the changed priority validation on the deployed isolated API without
 // introducing a persistent register entry. A self-parent is rejected after
 // priority validation, before INSERT; P5 must fail earlier, on priority.
 if(process.env.RETRY_SOURCE_RUN_ID&&process.env.LOCKED_QA_DIR){
  const plan=JSON.parse(await readFile(process.env.LOCKED_QA_DIR+'/selected-retry.json','utf8'));
  if(plan.reuse?.backendReview?.scope==='pdf-priority-independent-v1'){
   assert.equal(base,'https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110');
   assert.match(process.env.GITHUB_RUN_ID||'',/^[1-9][0-9]*$/);
   const id='QA-P4-'+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT;
   const record={id,register:'developments',title:'Synthetic QA priority validation',description:'Isolated read-only validation boundary; no register record is created.',sourceTaskKey:'qa:priority:'+id,status:'new',priority:'P4',detectedAt:new Date().toISOString(),roles:['owner'],parent_record_id:id};
   const post=(r,as='owner')=>api('/api/engineering-registers',{method:'POST',body:{action:'create',record:r},as});
   const valid=await post(record);assert.equal(valid.status,400);assert.equal((await valid.json()).error,'INVALID_PARENT_RECORD');
   const invalid=await post({...record,priority:'P5'});assert.equal(invalid.status,400);assert.equal((await invalid.json()).error,'Invalid priority');
   const foreign=await post(record,'carrierA');assert.equal(foreign.status,403);
   rec.priorityValidation={result:'PASS',P4:'accepted-before-parent-validation',P5:'rejected',foreignDenied:true,noWrite:true};
   console.log('REVIEWED_INDEPENDENT_PRIORITY_PASS',JSON.stringify(rec.priorityValidation));
  }
 }
 // Public Support is independent of the FAQ and cooperation register.
 const supportNonce=Date.now(),supportSubject='QA_ONLY_SUPPORT_'+supportNonce;
 const supportPublic=await createPublicPage(),supportPage=supportPublic.page;
 await supportPage.locator('#public-support-entry').click();const supportForm=supportPage.locator('#public-support-form');await supportForm.waitFor();
 for(const[name,value]of Object.entries({name:'Synthetic QA contact',contact:'qa@example.invalid',subject:supportSubject,message:'Синтетическая проверка отдельного обращения поддержки и приватной обработки владельцем.'}))await supportForm.locator('[name='+name+']').fill(value);
 await supportForm.locator('[name=consent]').check();const supportSent=supportPage.waitForResponse(r=>r.url().includes('/api/support-requests')&&r.request().method()==='POST');await supportForm.locator('button[type=submit]').click();const supportResponse=await supportSent;assert.equal(supportResponse.status(),201);const supportBody=supportResponse.request().postDataJSON(),supportId=(await supportResponse.json()).reference;
 const supportReplay=await api('/api/support-requests',{method:'POST',body:supportBody,as:null});assert.equal(supportReplay.status,200);assert.equal((await supportReplay.json()).reference,supportId);
 assert.equal((await api('/api/support-requests',{method:'POST',body:{...supportBody,message:supportBody.message+' changed'},as:null})).status,409);
 for(const as of [null,'carrierA'])assert.equal((await api('/api/support-requests',{as})).status,403);await supportPublic.close();
 await page.locator('#owner-support-inbox').click();const supportDialog=page.locator('dialog.public-support'),supportCard=supportDialog.locator('article').filter({hasText:supportSubject});await supportCard.waitFor();
 for(const label of ['Прочитано','В работе','Завершено']){
  await supportCard.locator('details > summary').first().click();await supportCard.locator('textarea').fill('Синтетическая QA-проверка: '+label);
  const changed=page.waitForResponse(r=>r.url().includes('/api/support-requests')&&r.request().method()==='POST');await supportCard.getByRole('button',{name:label,exact:true}).click();assert.equal((await changed).status(),200);await page.waitForFunction(({subject,label})=>[...document.querySelectorAll('.support-inbox article > details > summary')].some(n=>n.textContent.includes(subject)&&n.textContent.includes(label)),{subject:supportSubject,label});
 }
 const supportRecord=(await(await api('/api/support-requests')).json()).items.find(row=>row.id===supportId);assert.equal(supportRecord.status,'closed');assert.equal(supportRecord.history.length,3);assert.equal((await api('/api/support-requests',{method:'POST',body:{action:'set_status',id:supportId,status:'in_progress',expectedStatus:'new'}})).status,409);
 assert.equal((await api('/api/support-requests',{method:'POST',body:{action:'set_status',id:supportId,status:'read',expectedStatus:'closed'},as:'carrierA'})).status,403);
 await supportDialog.locator('.support-close').click();rec.publicSupport={reference:supportId,publicFormSubmitted:true,retrySameReference:true,payloadConflictDenied:true,foreignReadsAndWritesDenied:true,ownerHistoryLength:3,status:'closed',mocks:false};
 let checkpoint={};try{checkpoint=JSON.parse(await readFile(privateState,'utf8'));}catch{}
 const nonce=checkpoint.proposalsVerified?checkpoint.nonce:Date.now(),bytes=Buffer.from('QA SH50 private commercial proposal '+nonce+'\n'),company='QA_ONLY_SH50_'+nonce;
 let reference=checkpoint.reference,item;
 if(!checkpoint.proposalsVerified){
 let proposalRequestId;const form=()=>{const f=new FormData();f.set('requestId',proposalRequestId);for(const[k,v]of Object.entries({partnerKind:'carrier',company,contactName:'Synthetic QA contact',contactDetails:'qa@example.invalid',message:'Synthetic complete commercial proposal '+nonce,consent:'true',website:''}))f.set(k,v);f.set('attachments',new Blob([bytes],{type:'text/plain'}),'qa-proposal.txt');return f;};
 const anonymous=await createPublicPage(),publicPage=anonymous.page;
 const fillPublic=async()=>{const f=publicPage.locator('#lw-contact-form');await f.waitFor({timeout:30000});for(const[name,value]of Object.entries({partnerKind:'carrier',company,contactName:'Synthetic QA contact',contactDetails:'qa@example.invalid',message:'Synthetic complete commercial proposal '+nonce})){if(name==='partnerKind')await f.locator('[name='+name+']').selectOption(value);else await f.locator('[name='+name+']').fill(value);}await f.locator('[name=consent]').check();await f.locator('[name=attachments]').setInputFiles({name:'qa-proposal.txt',mimeType:'text/plain',buffer:bytes});return f;};
 let publicForm=await fillPublic();const sent=publicPage.waitForResponse(r=>r.url().includes('/api/partner-inquiries')&&r.request().method()==='POST');await publicForm.locator('button[type=submit]').click();const posted=await sent;assert.equal(posted.status(),201);reference=(await posted.json()).reference;
 proposalRequestId=await publicPage.evaluate(()=>JSON.parse(sessionStorage.getItem('freight-staging-cooperation-operation')).requestId);
 await publicPage.reload();publicForm=await fillPublic();const resend=publicPage.waitForResponse(r=>r.url().includes('/api/partner-inquiries')&&r.request().method()==='POST');await publicForm.locator('button[type=submit]').click();assert.equal((await resend).status(),200);await anonymous.close();
 const repeated=await api('/api/partner-inquiries',{method:'POST',body:form(),as:null});assert.equal(repeated.status,200);assert.equal((await repeated.json()).already,true);
 await page.locator('[data-ow-register="cooperation"]').click();await page.locator('#ow-cooperation-screen').waitFor();await page.locator('[data-lw-refresh]').click();
 const card=page.locator('[data-inquiry-id]').filter({hasText:company});await card.waitFor({timeout:45000});await card.locator('summary').click();
 await card.locator('[data-inquiry-status]').selectOption('read');const saved=page.waitForResponse(r=>r.url().includes('/api/partner-inquiries')&&r.request().method()==='PATCH');await card.locator('[data-lw-status]').click();assert.equal((await saved).status(),200);
 const list=await(await api('/api/partner-inquiries')).json();item=list.items.find(i=>i.company_name===company);assert.ok(item);assert.equal(item.status,'read');assert.equal(item.attachments.length,1);assert.equal(item.history.length,1);
 const file=await api('/api/partner-inquiries/attachments/'+item.attachments[0].id);assert.equal(file.status,200);assert.equal(digest(Buffer.from(await file.arrayBuffer())),digest(bytes));
 if(!await card.locator('details').evaluate(el=>el.open))await card.locator('summary').click();const downloaded=page.waitForEvent('download');await card.locator('[data-lw-file]').click();const download=await downloaded;const stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);assert.equal(digest(Buffer.concat(chunks)),digest(bytes));
 for(const status of ['in_progress','closed','rejected']){const r=await api('/api/partner-inquiries',{method:'PATCH',body:{id:item.id,status}});assert.equal(r.status,200);}
 const retry=await api('/api/partner-inquiries',{method:'PATCH',body:{id:item.id,status:'rejected'}});assert.equal((await retry.json()).already,true);
 item=(await(await api('/api/partner-inquiries')).json()).items.find(i=>i.id===item.id);assert.equal(item.history.length,4);
 assert.equal((await api('/api/partner-inquiries/attachments/'+item.attachments[0].id,{as:null})).status,403);
 await writeFile(privateState,JSON.stringify({inquiry:item.id,attachment:item.attachments[0].id,reference,nonce,company,proposalsVerified:true,sha256:digest(bytes)}),{mode:0o600});
 }else{
 item=(await(await api('/api/partner-inquiries')).json()).items.find(i=>i.id===checkpoint.inquiry);assert.ok(item);assert.equal(item.status,'rejected');assert.equal(item.history.length,4);assert.equal(item.attachments.length,1);
 const file=await api('/api/partner-inquiries/attachments/'+item.attachments[0].id);assert.equal(file.status,200);assert.equal(digest(Buffer.from(await file.arrayBuffer())),checkpoint.sha256);await page.locator('[data-ow-register="cooperation"]').click();rec.retainedCooperationEvidence={checkpoint:true,noNewSubmissions:true};
 }
 rec.cooperation={id:item.id,attachments:1,sha256:digest(bytes),statusEvents:4,retriesUnchanged:true};
 await page.reload();await page.locator('#ow-cooperation-screen').waitFor();await page.locator('[data-partner-search]').fill(company);await page.locator('[data-inquiry-id="'+item.id+'"]').waitFor({timeout:45000});assert.equal(await page.locator('[data-inquiry-id]').count(),1);
 await page.locator('[data-ow-register="process"]').click();const svg=page.locator('#ow-process-editor svg');await svg.waitFor();const first=svg.locator('[data-editor-node]').first();await first.waitFor();
 const clickBlock=async id=>{
  // The graph uses a multi-lane SVG. Fit the full graph before testing an actual pointer selection.
  await page.getByRole('button',{name:'Показать всю схему',exact:true}).click();
  const target=svg.locator('[data-editor-node="'+id+'"]');
  await target.waitFor({state:'visible'});
  await target.click();
  await page.waitForFunction(expected=>document.querySelector('#ow-process-editor svg')?.dataset.selectedNode===expected,id);
  await page.locator('[name="editor-title"]').waitFor({state:"visible"});
 };
 const initial=await(await api('/api/process-models')).json();const approvedHash=initial.approvedHash;if(checkpoint.firstDraft){const historical=(await(await api('/api/process-models?id='+checkpoint.firstDraft)).json()).revision;if(historical.model.version!==initial.approvedModel.version){checkpoint.legacyEditorProof={modelVersion:historical.model.version,firstDraft:checkpoint.firstDraft,secondDraft:checkpoint.secondDraft,rollbackDraft:checkpoint.rollbackDraft};delete checkpoint.firstDraft;delete checkpoint.secondDraft;delete checkpoint.rollbackDraft;delete checkpoint.conditionNode;await writeFile(privateState,JSON.stringify(checkpoint),{mode:0o600});rec.editorScenarioUpdatedForApprovedModel=initial.approvedModel.version;}}const id=await first.getAttribute('data-editor-node');
 const persist=async fields=>{checkpoint={...JSON.parse(await readFile(privateState,'utf8')),...fields};await writeFile(privateState,JSON.stringify(checkpoint),{mode:0o600});};
 const openRevision=async revision=>{const button=page.locator('#ow-process-editor [data-revision-id="'+revision+'"]').getByRole('button',{name:'Открыть версию',exact:true});await button.waitFor({state:'visible',timeout:60000});const[response]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/process-models')&&new URL(r.url()).searchParams.get('id')===revision,{timeout:60000}),button.click()]);assert.equal(response.status(),200);await page.locator('#ow-process-editor[data-loaded-revision="'+revision+'"][aria-busy="false"]').waitFor({state:'visible',timeout:30000});};
 let firstVersion,firstModel;
 if(!checkpoint.firstDraft){
  await clickBlock(id);const box=await first.boundingBox();await page.mouse.move(box.x+30,box.y+20);await page.mouse.down();await page.mouse.move(box.x+85,box.y+65,{steps:8});await page.mouse.up();
  await page.locator('[name="editor-title"]').fill('QA stage '+nonce);await page.locator('[name="editor-role"]').selectOption('carrier');await page.locator('[name="editor-assignee"]').fill('Synthetic QA assignee');
  await page.getByRole('button',{name:'Добавить условие',exact:true}).click();const condition=await svg.locator('[data-editor-node]').last().getAttribute('data-editor-node');await page.locator('[name="editor-title"]').fill('QA condition '+nonce);
  await clickBlock(id);await page.getByRole('button',{name:'Соединить выбранный → следующий',exact:true}).click();await page.waitForFunction(id=>document.querySelector('#ow-process-editor svg')?.dataset.connectFrom===id,id);await clickBlock(condition);await clickBlock(id);await page.locator('[data-editor-edge="'+condition+'"]').fill('Synthetic QA condition; not activated');
  const uiSave=page.waitForResponse(r=>r.url().includes('/api/process-models')&&r.request().method()==='POST');await page.getByRole('button',{name:'Сохранить черновик',exact:true}).click();assert.equal((await uiSave).status(),201);
  firstVersion=(await(await api('/api/process-models')).json()).revisions[0];await persist({firstDraft:firstVersion.id,conditionNode:condition});
 }else firstVersion={id:checkpoint.firstDraft};
 const savedRevision=(await(await api('/api/process-models?id='+firstVersion.id)).json()).revision;firstModel=savedRevision.model;const replay={action:'save',model:firstModel,baseHash:approvedHash,requestId:savedRevision.request_id};const replayed=await api('/api/process-models',{method:'POST',body:replay});assert.equal(replayed.status,200);assert.equal((await replayed.json()).revision.id,firstVersion.id);const conflicting=structuredClone(replay);conflicting.model.processes[0].nodes[0].title+=' changed request body';assert.equal((await api('/api/process-models',{method:'POST',body:conflicting})).status,409);for(const change of [m=>delete m.roles,m=>m.processes.pop(),m=>m.processes[0].nodes[0].assignee={}]){const invalid=structuredClone(firstModel);change(invalid);assert.equal((await api('/api/process-models',{method:'POST',body:{action:'save',model:invalid,baseHash:approvedHash,requestId:crypto.randomUUID()}})).status,400);}assert.equal((await api('/api/process-models',{method:'POST',body:{action:'save',model:firstModel,baseHash:approvedHash,requestId:crypto.randomUUID(),expectedRevisionId:null}})).status,409);assert.equal(typeof firstModel,'object');assert.equal(firstModel.processes.length,10);assert.equal(firstModel.processes[0].nodes.find(n=>n.id===id).title,'QA stage '+nonce);assert.ok(firstModel.processes[0].nodes.some(n=>n.id===checkpoint.conditionNode));assert.ok(firstModel.processes[0].edges.some(e=>e.to===checkpoint.conditionNode));
 await page.reload();await page.locator('[data-ow-register="process"]').click();await page.locator('#ow-process-editor svg').waitFor();await openRevision(firstVersion.id);await clickBlock(id);assert.equal(await page.locator('[name="editor-title"]').inputValue(),'QA stage '+nonce);
 if(!checkpoint.secondDraft){await page.locator('[name="editor-title"]').fill('QA second stage '+nonce);const second=page.waitForResponse(r=>r.url().includes('/api/process-models')&&r.request().method()==='POST');await page.getByRole('button',{name:'Сохранить черновик',exact:true}).click();assert.equal((await second).status(),201);await persist({secondDraft:(await(await api('/api/process-models')).json()).revisions[0].id});}
 await page.locator('[data-revision-id="'+checkpoint.secondDraft+'"]').getByRole('button',{name:'Сравнить с предыдущей',exact:true}).click();await page.locator('.ow-editor-diff').waitFor();assert.match(await page.locator('.ow-editor-diff').innerText(),/QA second stage/);
 if(!checkpoint.rollbackDraft){const rollback=page.waitForResponse(r=>r.url().includes('/api/process-models')&&r.request().method()==='POST');await page.locator('[data-revision-id="'+firstVersion.id+'"]').getByRole('button',{name:'Восстановить в новый черновик',exact:true}).click();assert.equal((await rollback).status(),201);await persist({rollbackDraft:(await(await api('/api/process-models')).json()).revisions[0].id});}
 const after=await(await api('/api/process-models')).json();assert.equal(after.approvedHash,approvedHash);const restored=(await(await api('/api/process-models?id='+checkpoint.rollbackDraft)).json()).revision;assert.equal(restored.restored_from,firstVersion.id);assert.equal(restored.model.processes[0].nodes.find(n=>n.id===id).title,'QA stage '+nonce);
 await openRevision(checkpoint.rollbackDraft);
 assert.equal((await api('/api/process-models',{method:'POST',body:{action:'activate'}})).status,403);
 const exportEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Экспорт draw.io',exact:true}).click();const exported=await exportEvent,xmlChunks=[];for await(const chunk of await exported.createReadStream())xmlChunks.push(chunk);const xml=Buffer.concat(xmlChunks);assert.match(xml.toString(),/portalModel/);for(let n=1;n<=10;n++)assert.ok(xml.includes(Buffer.from('P'+String(n).padStart(2,'0'))));
 await page.locator('#ow-process-editor input[type=file][accept*=".drawio"]').setInputFiles({name:'qa-roundtrip.drawio',mimeType:'application/xml',buffer:xml});assert.equal(await svg.locator('[data-editor-node]').count(),restored.model.processes[0].nodes.length);
 const svgDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Экспорт SVG',exact:true}).click();const svgFile=await svgDownload,svgChunks=[];for await(const chunk of await svgFile.createReadStream())svgChunks.push(chunk);const svgBytes=Buffer.concat(svgChunks);assert.match(svgBytes.toString(),/data-portal-model/);await page.locator('#ow-process-editor input[type=file]').setInputFiles({name:'qa-roundtrip.svg',mimeType:'image/svg+xml',buffer:svgBytes});assert.equal(await svg.locator('[data-editor-node]').count(),restored.model.processes[0].nodes.length);
 const finalSave=page.waitForResponse(r=>r.url().includes('/api/process-models')&&r.request().method()==='POST');await page.getByRole('button',{name:'Сохранить черновик',exact:true}).click();assert.ok([200,201].includes((await finalSave).status()));
 rec.alignment={archives:3,sourceHashVerified:true,cooperation:{id:item.id,attachments:1,sha256:digest(bytes),statusEvents:4,retriesUnchanged:true},processEditor:{saved:true,reopened:true,versionDiffVerified:true,restoredAsNewVersion:true,approvedModelUnchanged:true,drawioRoundTrip:true,svgRoundTrip:true,requestReplayUnchanged:true,conflictingReplayDenied:true,malformedDraftsDenied:true,staleTabDenied:true,processes:10},mocks:false};
}
