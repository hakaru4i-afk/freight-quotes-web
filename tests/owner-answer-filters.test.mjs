import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const script=readFileSync(new URL("../owner-answer-filters-20261124.js",import.meta.url),"utf8");
const page=readFileSync(new URL("../index.html",import.meta.url),"utf8");
test("answer deadline filters load in owner portal",()=>{
 assert.match(page,/owner-answer-filters-20261124\.js/);
 for(const label of ["Срок с","Срок по","Номер заказа","Перевозчик","Статус ответа","Сбросить"])
   assert.ok(script.includes(label),label);
});
test("filtering is presentation-only, with stable deadline range and Minsk date",()=>{
 assert.match(script,/timeZone:"Europe\/Minsk"/);
 assert.match(script,/deadline>=state\.from/);
 assert.match(script,/deadline<=state\.to/);
 assert.match(script,/row\.style\.display/);
 assert.doesNotMatch(script,/fetch\s*\(|XMLHttpRequest|localStorage|POST|PATCH|DELETE/);
});

const stageScript=readFileSync(new URL("../test/owner-answer-filters-20261124.js",import.meta.url),"utf8");
const stagePage=readFileSync(new URL("../test/index.html",import.meta.url),"utf8");
test("A04: both environments load the same filter exactly once",()=>{
 assert.equal(stageScript,script);
 for(const html of [page,stagePage]){
   const version=createHash("sha1").update("blob "+Buffer.byteLength(script)+"\0").update(script).digest("hex").slice(0,12);
   const matches=[...html.matchAll(/<script defer src="\.\/owner-answer-filters-20261124\.js\?v=([^"]+)"><\/script>/g)];
   assert.deepEqual(matches.map(m=>m[1]),[version]);
 }
});
function runFilter(source){
 let observer,mutations=0,frames=[];
 const elements=[];
 function node(tag,value=""){
   let content=value;
   const el={tagName:tag.toUpperCase(),children:[],style:{},isConnected:true,events:{},value:"",
     append(...kids){this.children.push(...kids);},add(o){this.children.push(o);},
     addEventListener(name,fn){this.events[name]=fn;},setAttribute(){},
     querySelectorAll(sel){if(sel==="input")return elements.filter(n=>n.tagName==="INPUT");return [];},
     get textContent(){return content;},set textContent(v){content=v;if(tag==="span"){mutations++;observer?.();}}
   };
   elements.push(el);return el;
 }
 const rows=[["A-101","STA","2026-01-01","Не получен","Нет ответа","—"],["A-102","RSG","2026-12-31","Рассмотрен","Вовремя","—"]].map(values=>{
   const r=node("tr");r.children=values.map(v=>node("td",v));return r;
 });
 const parent={insertBefore(){}},wrapper={parentNode:parent};
 const table={isConnected:true,closest:()=>wrapper,querySelectorAll:s=>s==="tbody tr"?rows:[node("th","Перевозчик")]};
 const section={querySelectorAll:()=>[table]};
 const heading={textContent:"Контроль ответов по заявкам",closest:()=>section};
 const document={documentElement:{},readyState:"complete",querySelectorAll:()=>[heading],getElementById:()=>null,createElement:node};
 class MutationObserver{constructor(fn){observer=fn;}observe(){}}
 function Option(label,value){this.label=label;this.value=value;}
 new Function("document","MutationObserver","requestAnimationFrame","Option",source)(document,MutationObserver,fn=>frames.push(fn),Option);
 function flush(){let n=0;while(frames.length){if(++n>20)throw Error("Mutation observer did not settle");frames.shift()();}}
 flush();
 const fields=elements.filter(x=>x.tagName==="INPUT");
 const count=elements.find(x=>x.tagName==="SPAN"&&x.textContent.startsWith("Показано:"));
 const snapshot=()=>rows.map(r=>r.hidden);
 assert.deepEqual(snapshot(),[false,false]);assert.equal(count.textContent,"Показано: 2 из 2");
 const prev=mutations;observer();flush();assert.equal(mutations,prev);
 fields[2].value="101";fields[2].events.input();flush();
 assert.deepEqual(snapshot(),[false,true]);assert.equal(count.textContent,"Показано: 1 из 2");
 const reset=elements.find(x=>x.tagName==="BUTTON");reset.events.click();flush();
 assert.deepEqual(snapshot(),[false,false]);
 const status=elements.find(x=>x.tagName==="SELECT");status.value="timely";status.events.change();flush();
 assert.deepEqual(snapshot(),[true,false]);
}
test("A04: filter mounts, searches, resets and settles DOM updates in both environments",()=>{
 for(const s of [script,stageScript])runFilter(s);
});
