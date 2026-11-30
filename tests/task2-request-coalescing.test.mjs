import test from'node:test';import assert from'node:assert/strict';
import{readFileSync}from'node:fs';import{runInNewContext}from'node:vm';
const source=readFileSync('test/task2-panel.js','utf8');
const code=source.slice(source.indexOf(' let listFlight=null'),source.indexOf(' async function update(action,fields,files){'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const requests=[],state={selected:'A',listView:'active',items:[],notice:''};
 const context={state,document:{querySelector:()=>null},get(query){const r=Promise.withResolvers();requests.push({query,...r});return r.promise;},show(){},alertText(){}};
 runInNewContext(code+'\nglobalThis.load=loadList;',context);return{state,requests,load:context.load};
}
const recipientReply={viewer:'owner@qa.test',recipients:[{login:'logistic@qa.test',name:'QA Logistic'}]};
test('twenty overlapping mounts share one list, recipient lookup and detail request',{timeout:5000},async()=>{
 const f=fixture(),pending=Array.from({length:20},()=>f.load());assert.equal(f.requests.length,1);assert.equal(f.requests[0].query,'');
 f.requests[0].resolve({role:'owner',items:[{order_code:'A',process_status:'in_progress'}]});await tick();assert.equal(f.requests.length,2);
 assert.equal(f.requests[1].query,'?logistic_recipients=1');f.requests[1].resolve(recipientReply);await tick();assert.equal(f.requests.length,3);
 assert.equal(f.requests[2].query,'?order=A');f.requests[2].resolve({shipment:{order_code:'A'}});await Promise.all(pending);assert.equal(f.state.detail.shipment.order_code,'A');
 assert.equal(f.requests.length,3);assert.equal(f.state.login,recipientReply.viewer);assert.equal(f.state.logistics[0].login,'logistic@qa.test');
});
test('a refresh after mutation supersedes a stale in-flight list',{timeout:5000},async()=>{
 const f=fixture(),old=f.load(),fresh=f.load({force:true});assert.equal(f.requests.length,2);
 f.requests[1].resolve({role:'owner',items:[{order_code:'B',process_status:'in_progress'}]});await tick();assert.equal(f.requests.length,3);
 assert.equal(f.requests[2].query,'?logistic_recipients=1');f.requests[2].resolve(recipientReply);await tick();assert.equal(f.requests.length,4);
 assert.equal(f.requests[3].query,'?order=B');f.requests[3].resolve({shipment:{order_code:'B'},revision:2});await fresh;
 f.requests[0].resolve({role:'owner',items:[{order_code:'A',process_status:'in_progress'}]});await old;
 assert.equal(f.state.selected,'B');assert.equal(f.state.detail.revision,2);assert.equal(f.requests.length,4);
});
test('a failed read is released so a user can retry',{timeout:5000},async()=>{
 const f=fixture(),first=f.load();f.requests[0].reject(Error('Unavailable'));await assert.rejects(first,/Unavailable/);
 const next=f.load();assert.equal(f.requests.length,2);f.requests[1].resolve({role:'owner',items:[]});await tick();assert.equal(f.requests.length,3);
 assert.equal(f.requests[2].query,'?logistic_recipients=1');f.requests[2].resolve(recipientReply);await next;assert.equal(f.state.detail,null);assert.equal(f.requests.length,3);
});
test('a late recipient response cannot overwrite a more recent owner list',{timeout:5000},async()=>{
 const f=fixture(),old=f.load();f.requests[0].resolve({role:'owner',items:[{order_code:'A',process_status:'in_progress'}]});await tick();
 assert.equal(f.requests[1].query,'?logistic_recipients=1');
 const fresh=f.load({force:true});f.requests[2].resolve({role:'owner',items:[{order_code:'B',process_status:'in_progress'}]});await tick();
 assert.equal(f.requests[3].query,'?logistic_recipients=1');f.requests[3].resolve(recipientReply);await tick();
 assert.equal(f.requests[4].query,'?order=B');f.requests[4].resolve({shipment:{order_code:'B'}});await fresh;
 f.requests[1].resolve({viewer:'stale@qa.test',recipients:[]});await old;
 assert.equal(f.state.selected,'B');assert.equal(f.state.detail.shipment.order_code,'B');assert.equal(f.state.login,recipientReply.viewer);assert.equal(f.requests.length,5);
});
