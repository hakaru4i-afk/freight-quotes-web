// P0: keep authorized carrier notifications visible if the optional dashboard projection is missing.
// Apply to the isolated candidate only; the protected release flow owns Production.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const path='test/app.js';
const source=readFileSync(path,'utf8');
const start=source.indexOf('function issue124CarrierMatches(');
const end=source.indexOf('const issue124Stages',start);
assert.ok(start>=0&&end>start,'CARRIER_MATCH_HELPER_NOT_FOUND');
const old=source.slice(start,end);
const expectedOld='function issue124CarrierMatches(n,dashboard,key,bids=[]){\n if(dashboard?.version!==1)return key==="all"||issue47Stage(n,bids)===key;\n const item=dashboard.items.find(x=>x.id===n.id);\n return !!item&&(item.stage===key||item.filters.includes(key));\n}\n';
const replacement=`function issue124CarrierMatches(n,dashboard,key,bids=[]){
 // All already-authorized notifications remain visible even if optional dashboard metadata is incomplete.
 if(key==="all")return true;
 const item=dashboard?.version===1&&Array.isArray(dashboard.items)?dashboard.items.find(x=>x&&String(x.id)===String(n.id)):null;
 if(item&&typeof item.stage==="string"&&Array.isArray(item.filters))return item.stage===key||item.filters.includes(key);
 let stage=n.dashboard_stage||issue47Stage(n,bids);
 if(!n.dashboard_stage){
  if(n.lifecycle_state==="annulled")stage="archive";
  else if(n.round_result==="lost")stage="lost";
  else if(n.round_result==="declined"||n.decline_reason)stage="declined";
  else if(stage==="new"&&n.read_at)stage="viewed";
 }
 return stage===key||(key==="archive"&&["declined","lost","archive"].includes(stage))||(key==="requires_response"&&["new","viewed","preparing"].includes(stage));
}
`;
assert.ok(old===expectedOld||old===replacement,'SOURCE_CHANGED_REVIEW_REQUIRED');
const candidate=source.slice(0,start)+replacement+source.slice(end);
const stageStart=candidate.indexOf('function issue47Stage(n,b)'),stageEnd=candidate.indexOf('function issue47StageLabel',stageStart);
assert.ok(stageStart>=0&&stageEnd>stageStart);
const match=vm.runInNewContext(candidate.slice(stageStart,stageEnd)+replacement+';issue124CarrierMatches');
const n={id:'42',is_current:1,workflow_status:'new'};
const cases=[
 [n,{version:1,items:[]},'all',true],
 [n,{version:1,items:null},'all',true],
 [{...n,read_at:'2026-12-04'},null,'viewed',true],
 [{...n,round_result:'lost'},null,'lost',true],
 [n,null,'requires_response',true],
 [n,{version:1,items:[{id:42,stage:'review',filters:['all']}]},'review',true],
 [{...n,round_result:'declined'},null,'archive',true],
 [n,{version:1,items:[{id:'42',stage:'review',filters:['all']}]},'new',false]
];
for(const [note,dashboard,key,expected] of cases)assert.equal(match(note,dashboard,key,[]),expected,key);
if(process.argv.includes('--apply'))writeFileSync(path,candidate);
else assert.equal(source,candidate,'PATCH_NOT_APPLIED');
console.log('P0_CARRIER_MATCH_REGRESSION_PASS',cases.length+'/'+cases.length);

/* P0 second phase: a 200 response with a missing list is NOT a successful empty cabinet. */
const readHelper="async function issue124ReadCarrierSnapshot(request=fetch,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))){\n let failure;\n for(let attempt=0;attempt<3;attempt++){\n  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);\n  try{\n   const response=await request(\"/api/carrier\",{cache:\"no-store\",signal:controller.signal});\n   const payload=await response.json().catch(()=>null);\n   if(!response.ok){\n    const err=Object.assign(new Error(typeof payload?.error===\"string\"&&payload.error?payload.error:\"Не удалось загрузить кабинет (HTTP \"+response.status+\")\"),{status:response.status,policy:payload?.policy,permanent:response.status>=400&&response.status<500&&![408,429].includes(response.status)});\n    throw err;\n   }\n   if(!payload||!Array.isArray(payload.notifications)||!Array.isArray(payload.bids))throw Error(\"Сервер вернул неполные данные кабинета\");\n   return payload;\n  }catch(error){failure=error;if(error?.permanent||attempt===2)throw error;}\n  finally{clearTimeout(timer);}\n  await delay(250*(attempt+1));\n }\n throw failure;\n}\n";
const loadChanges=[["const issue124ReadInFlight=(0,Nt.useRef)(new Set);async function de(){try{let x=await fetch(\"/api/carrier\"),re=await x.json();if(re.policy&&w(re.policy),!x.ok)throw Error(re.error);setDashboard(re.dashboard||null),A(re.bids),R(re.notifications||[]),M(re.token||\"\"),y(new Date().toLocaleTimeString(\"ru-RU\",{hour:\"2-digit\",minute:\"2-digit\",timeZone:\"Europe/Minsk\"})),E(\"\")}catch(x){E(x.message)}finally{T(!1)}}(0,Nt.useEffect)(()=>{de();let x=()=>{document.hidden||de()},re=setInterval(de,3e4),H=setInterval(()=>K(C=>C+1),1e3);return window.addEventListener(\"focus\",x),document.addEventListener(\"visibilitychange\",x),()=>{clearInterval(re),clearInterval(H),window.removeEventListener(\"focus\",x),document.removeEventListener(\"visibilitychange\",x)}},[]);","const issue124ReadInFlight=(0,Nt.useRef)(new Set),issue124LoadEpoch=(0,Nt.useRef)(0),issue124LoadActive=(0,Nt.useRef)(null);\nfunction issue124ClearSnapshot(){setDashboard(null);A([]);R([]);M(\"\");y(\"\");c(\"\");}\nasync function de(){\n if(issue124LoadActive.current)return issue124LoadActive.current;\n const epoch=++issue124LoadEpoch.current,subject=window.freightAccess?.login||\"\";\n const current=()=>epoch===issue124LoadEpoch.current&&subject===(window.freightAccess?.login||\"\");\n const task=(async()=>{try{\n  const re=await issue124ReadCarrierSnapshot();\n  if(!current())return;\n  if(re.policy)w(re.policy);\n  const projection=re.dashboard;\n  setDashboard(projection?.version===1&&Array.isArray(projection.items)&&projection.counts&&typeof projection.counts===\"object\"?projection:null);\n  A(re.bids);R(re.notifications);M(re.token||\"\");y(new Date().toLocaleTimeString(\"ru-RU\",{hour:\"2-digit\",minute:\"2-digit\",timeZone:\"Europe/Minsk\"}));E(\"\");\n }catch(error){\n  if(!current())return;\n  if(error?.status===401||error?.status===403){issue124ClearSnapshot();if(error.policy)w(error.policy);}\n  E(error?.message||\"Не удалось загрузить кабинет\");\n }finally{if(current())T(!1);}})();\n issue124LoadActive.current=task;\n try{await task;}finally{if(issue124LoadActive.current===task)issue124LoadActive.current=null;}\n}\n(0,Nt.useEffect)(()=>{de();let x=()=>{document.hidden||de()},access=()=>{issue124LoadEpoch.current++;issue124LoadActive.current=null;issue124ClearSnapshot();w(null);E(\"\");T(!0);if(window.freightAccess?.role===\"carrier\")de();else T(!1);},re=setInterval(de,3e4),H=setInterval(()=>K(C=>C+1),1e3);return window.addEventListener(\"focus\",x),document.addEventListener(\"visibilitychange\",x),window.addEventListener(\"freight-access-updated\",access),()=>{issue124LoadEpoch.current++;issue124LoadActive.current=null;clearInterval(re);clearInterval(H);window.removeEventListener(\"focus\",x);document.removeEventListener(\"visibilitychange\",x);window.removeEventListener(\"freight-access-updated\",access)}},[]);"],["className:\"carrier-requests\",children:[o(\"div\",{className:\"bar\"","className:\"carrier-requests\",children:[S&&r(\"p\",{role:\"status\",children:\"Загрузка заявок и предложений…\"}),N&&o(\"div\",{role:\"alert\",className:\"error\",children:[r(\"p\",{children:N}),r(\"button\",{type:\"button\",className:\"btn secondary\",onClick:de,children:\"Повторить загрузку\"})]}),o(\"div\",{className:\"bar\""],["id:\"carrier-offers\",className:\"card\",style:{marginTop:24},children:[","id:\"carrier-offers\",className:\"card\",style:{marginTop:24},children:[S&&r(\"p\",{role:\"status\",children:\"Загрузка предложений…\"}),N&&o(\"div\",{role:\"alert\",className:\"error\",children:[r(\"p\",{children:N}),r(\"button\",{type:\"button\",className:\"btn secondary\",onClick:de,children:\"Повторить загрузку\"})]}),"],["children:[\"/ \",j.length]","children:[\"/ \",(S||N)&&!D.length?\"…\":j.length]"],["):r(\"p\",{className:\"small\",children:\"\\u041D\\u043E\\u0432\\u044B\\u0435 \\u0437\\u0430\\u044F\\u0432\\u043A\\u0438 \\u043F\\u043E\\u044F\\u0432\\u044F\\u0442\\u0441\\u044F \\u0437\\u0434\\u0435\\u0441\\u044C","):(S||N)?null:r(\"p\",{className:\"small\",children:\"\\u041D\\u043E\\u0432\\u044B\\u0435 \\u0437\\u0430\\u044F\\u0432\\u043A\\u0438 \\u043F\\u043E\\u044F\\u0432\\u044F\\u0442\\u0441\\u044F \\u0437\\u0434\\u0435\\u0441\\u044C"],["):r(\"p\",{className:\"small\",children:\"\\u041E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u0437\\u0430\\u044F\\u0432\\u043A\\u0443 \\u0432\\u044B\\u0448\\u0435 \\u0438 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u044C\\u0442\\u0435 \\u043F\\u0435\\u0440\\u0432\\u044B\\u0439","):(S||N)?null:r(\"p\",{className:\"small\",children:\"\\u041E\\u0442\\u043A\\u0440\\u043E\\u0439\\u0442\\u0435 \\u0437\\u0430\\u044F\\u0432\\u043A\\u0443 \\u0432\\u044B\\u0448\\u0435 \\u0438 \\u043E\\u0442\\u043F\\u0440\\u0430\\u0432\\u044C\\u0442\\u0435 \\u043F\\u0435\\u0440\\u0432\\u044B\\u0439"]];
const exactReplace=(source,from,to)=>{
 if(source.includes(to))return source;
 assert.equal(source.split(from).length,2,"P0_SOURCE_REVIEW_REQUIRED");
 return source.replace(from,to);
};
for(const file of ["app.js","test/app.js"]){
 const before=readFileSync(file,"utf8");
 let next=before;
 for(const [from,to] of loadChanges)next=exactReplace(next,from,to);
 next=exactReplace(next,"function issue124CarrierMatches(",readHelper+"function issue124CarrierMatches(");
 if(process.argv.includes("--apply"))writeFileSync(file,next);
 else assert.equal(before,next,"P0_LOAD_PATCH_NOT_APPLIED:"+file);
}
const load=vm.runInNewContext(readHelper+";issue124ReadCarrierSnapshot",{AbortController,setTimeout,clearTimeout,Promise,Error,Object,Array});
const reply=(status,payload)=>({status,ok:status>=200&&status<300,json:async()=>payload});
const expected={notifications:Array.from({length:40},(_,i)=>({id:"synthetic-"+i})),bids:Array.from({length:19},(_,i)=>({id:"bid-"+i}))};
let calls=0;
assert.deepEqual(JSON.parse(JSON.stringify(await load(async()=>{calls++;return calls===1?reply(200,{bids:[]}):reply(200,expected)},async()=>{}))),expected);assert.equal(calls,2);
calls=0;assert.deepEqual(JSON.parse(JSON.stringify(await load(async()=>{calls++;if(calls===1)throw Error("network");return reply(200,expected)},async()=>{}))),expected);assert.equal(calls,2);
calls=0;await assert.rejects(load(async()=>{calls++;return reply(403,{error:"denied",policy:{blocked:true}})},async()=>{}),e=>e.status===403&&e.policy.blocked);assert.equal(calls,1);
calls=0;await assert.rejects(load(async()=>{calls++;return reply(200,{notifications:[]})},async()=>{}));assert.equal(calls,3);
assert.deepEqual(JSON.parse(JSON.stringify(await load(async()=>reply(200,{notifications:[],bids:[]}),async()=>{}))),{notifications:[],bids:[]});
calls=0;assert.deepEqual(JSON.parse(JSON.stringify(await load(async()=>{calls++;return calls===1?reply(503,{}):reply(200,expected)},async()=>{}))),expected);assert.equal(calls,2);
calls=0;await assert.rejects(load(async()=>{calls++;return reply(401,{error:"expired"})},async()=>{}),e=>e.status===401);assert.equal(calls,1);
console.log("P0_CARRIER_SNAPSHOT_REGRESSION_PASS 7/7");
if(process.argv.includes("--review-pair")){
 const {execFileSync}=await import("node:child_process");
 const read=file=>readFileSync(file,"utf8");
 const normalized=s=>s.replace(/import \{stagingRegionalUrl\} from "[^"]+";/,"REGION_IMPORT").replace(/var ey="https:\/\/[^"]+",Un="[^"]+",ad="[^"]+";window\.freightPreviewKey=ad;var id="[^"]+"/,"ENVIRONMENT_WIRING").replace(/currentVersion:"[a-f0-9]{20}"/,"BUILD_MARKER").replace(/environment:"(?:staging|production)"/g,"ENVIRONMENT_MARKER");
 assert.equal(normalized(read("app.js")),normalized(read("test/app.js")),"P0_SHARED_LOGIC_NOT_IDENTICAL");
 assert.ok(read("app.js").includes("ooclsrndeygojtofuyte")&&!read("app.js").includes("ibclzdkxiozbzmniiygv"));
 assert.ok(read("test/app.js").includes("ibclzdkxiozbzmniiygv")&&!read("test/app.js").includes("ooclsrndeygojtofuyte"));
 const scripts=s=>[...s.matchAll(/<script[^>]*src="\.\/([^"?]+)/g)].map(x=>x[1]);
 assert.deepEqual(scripts(read("index.html")),scripts(read("test/index.html")));
 const audit="scripts/release/production-promotion-audit.mjs";
 let source=read(audit);
 const sha=file=>execFileSync("git",["hash-object",file],{encoding:"utf8"}).trim();
 for(const file of ["app.js","index.html"]){
  const prefix='["test/'+file+'",{"stage":"100644:';
  const start=source.indexOf(prefix);
  assert.ok(start>=0&&source.indexOf(prefix,start+1)===-1,"PAIR_CONTRACT_NOT_UNIQUE");
  const end=source.indexOf('"reason":',start);
  assert.ok(end>start);
  const old=source.slice(start,end);
  assert.match(old,/"root":"100644:[a-f0-9]{40}",$/);
  source=source.slice(0,start)+prefix+sha("test/"+file)+'","root":"100644:'+sha(file)+'",'+source.slice(end);
 }
 writeFileSync(audit,source);
 console.log("P0_EXACT_CANDIDATE_PAIR_REVIEWED");
}
