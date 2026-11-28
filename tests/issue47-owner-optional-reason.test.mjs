import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const s=fs.readFileSync("test/app.js","utf8");
const html=fs.readFileSync("test/index.html","utf8");
const info=JSON.parse(fs.readFileSync("test/build-info.json","utf8"));
const start=s.indexOf("function Ny({bid:i,approval:c,selection:h,preselection:p,preselectionReady:ready,onChanged:m})");
const end=s.indexOf("Xe.unshift(",start);
const scope=s.slice(start,end);
const ru=t=>[...t].map(ch=>ch.charCodeAt(0)>127?"\\u"+ch.charCodeAt(0).toString(16).toUpperCase().padStart(4,"0"):ch).join("");
test("owner explanation optional but explicit selected bid remains required",()=>{
assert.ok(start>=0&&end>start);
assert.ok(scope.includes("Обоснование выбора (необязательно)") || scope.includes(ru("Обоснование выбора (необязательно)")));
assert.ok(!scope.includes('r("textarea",{required:!0,minLength:10'));
assert.ok(scope.includes('"/api/offer-selection"'));
assert.ok(scope.includes("bidId:i.id"));
assert.match(scope,/preliminaryId:action==="confirm"\?p\.id:undefined/);
assert.match(scope,/if\(u\|\|!canChoose\|\|\(action==="confirm"&&!P\)\)return/);
assert.match(scope,/r\("textarea",\{maxLength:2000,value:b/);
});
test("staging QA candidate cache bust matches app and reports actual shared staging API",()=>{
assert.equal(info.environment,"staging");
assert.equal(info.task2Complete,false);
assert.equal(info.task2.lastObservedBackendVersion,info.task2.backendVersion);
assert.ok(info.task2.backendVersion>=84);
assert.match(info.task2.backendDeploymentStatus,new RegExp(`SHARED_STAGING_API_V${info.task2.backendVersion}_ACTIVE`));
assert.equal(info.task2.backendFunction,"freight-api");
assert.match(s,/functions\/v1\/freight-api"/);
assert.doesNotMatch(s,/functions\/v1\/freight-api-qa-issue47qa/);
assert.match(info.task2.backendCandidate.sha256,/^[a-f0-9]{64}$/);
assert.ok(html.includes("./app.js?v="+info.servedAppBlobSha.slice(0,12)));
});

// Exercise the real rendered owner control, not the previous minified button shape.
test("owner controls permit final confirmation only for the preselected bid and lock finalized or active auction rounds",()=>{
 const render=(props)=>{
  const node=(type,props)=>({type,...props});
  const fn=vm.runInNewContext("("+scope+")",{
   document:{documentElement:{lang:"ru"}},ee:{useState:x=>[x,()=>{}],useRef:x=>({current:x})},
   Bi:()=>"request-id",r:node,o:node,Vi:"summary",J:x=>x
  });
  const view=fn({bid:{id:"bid-a"},approval:{id:"approval-a"},preselectionReady:true,...props});
  const buttons=[];
  const walk=x=>{if(Array.isArray(x))x.forEach(walk);else if(x&&typeof x==="object"){if(x.type==="button")buttons.push(x.children);walk(x.children)}};
  walk(view);return buttons;
 };
 assert.deepEqual(render({}),["Выбрать предварительно"]);
 assert.deepEqual(render({preselection:{bidId:"bid-a",notificationId:"approval-a"}}),["Обновить предварительный выбор","Подтвердить без тендера"]);
 assert.deepEqual(render({preselection:{bidId:"bid-b",notificationId:"approval-b"}}),["Выбрать предварительно"]);
 for(const props of [{selection:{bidId:"bid-a"}},{selection:{bidId:"bid-b"}},{preselection:{auctionActive:true}},{preselectionReady:false},{approval:null}])assert.deepEqual(render(props),[]);
});
