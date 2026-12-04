import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../test/backup-maintenance-client.js',import.meta.url),'utf8');
const blocked=()=>new Response(JSON.stringify({code:'BACKUP_MAINTENANCE',error:'ru'}),{status:503,headers:{'X-Freight-Maintenance':'backup'}});
function fixture(lang,clientSource=source){
 const calls=[],listeners={},body={children:[],appendChild(x){this.children.push(x);}},document={body,readyState:'loading',hidden:false,documentElement:{lang},createElement(){return {style:{},children:[],textContent:'',open:false,setAttribute(){},append(...children){this.children.push(...children);},addEventListener(){},showModal(){this.open=true;},close(){this.open=false;},focus(){},remove(){body.children=body.children.filter(x=>x!==this);}}},addEventListener(n,f){listeners[n]=f;}};
 let next=blocked();
 const window={localStorage:{getItem:()=>lang},fetch:async(input,init)=>{calls.push({input,init});return next;},addEventListener(n,f){listeners[n]=f;},setInterval(){}};
 vm.runInNewContext(clientSource,{window,document,location:{href:'https://hakaru4i-afk.github.io/freight-quotes-web/test/',origin:'https://hakaru4i-afk.github.io'},Request,Response,Headers,URL,AbortSignal,Error});
 return {window,body,calls,listeners,setNext(r){next=r;}};
}
for(const [lang,expected] of [['ru','Создаётся'],['en','Backup snapshot'],['zh','正在创建']]){
 test('localized rejection and no replay: '+lang,async()=>{
  const f=fixture(lang),payload=new FormData();payload.set('note','draft');payload.set('file',new Blob(['original']),'doc.txt');
  await assert.rejects(f.window.fetch('/api/quote',{method:'POST',body:payload}),e=>e.code==='BACKUP_MAINTENANCE'&&e.message.includes(expected));
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].init.body,payload);assert.equal(payload.get('note'),'draft');assert.equal(await payload.get('file').text(),'original');
  assert.equal(f.body.children[0].open,true);
  assert.match(f.body.children[0].children[1].textContent,new RegExp(expected));
  f.setNext(new Response(JSON.stringify({protocol:'freight-backup-admission-v1',maintenance:false})));
  await f.listeners.focus();assert.equal(f.body.children.length,0);assert.equal(f.calls.length,2);
 });
}
test('ordinary 503 and non-API responses unchanged',async()=>{
 const f=fixture('en');const r=new Response('unrelated',{status:503});f.setNext(r);
 assert.equal(await f.window.fetch('/api/quote',{method:'POST'}),r);
 f.setNext(blocked());assert.equal((await f.window.fetch('/asset.json')).status,503);assert.equal(f.body.children.length,0);
});
test('read rejection returns localized JSON, not false logout or success',async()=>{
 const f=fixture('zh');const r=await f.window.fetch('/api/session');assert.equal(r.status,503);assert.match((await r.json()).error,/正在创建/);
});
test('a stale idle poll cannot hide a newly confirmed maintenance banner', async()=>{
 const f=fixture('ru');
 let finish;
 f.setNext(new Promise(resolve=>{finish=resolve;}));
 const previousStatus=f.listeners.focus();
 f.setNext(blocked());
 await assert.rejects(f.window.fetch('/api/quote',{method:'POST'}),e=>e.code==='BACKUP_MAINTENANCE');
 assert.equal(f.body.children.length,1);
 const idle=()=>new Response(JSON.stringify({protocol:'freight-backup-admission-v1',maintenance:false}));
 finish(idle());
 await previousStatus;
 assert.equal(f.body.children.length,1);
 f.setNext(idle());
 await f.listeners.focus();
 assert.equal(f.body.children.length,0);
 assert.deepEqual(f.calls.map(x=>x.init?.method),['GET','POST','GET']);
});


test('production client is loaded before app and polls through the installed versioned API router',async()=>{
 const root=readFileSync(new URL('../backup-maintenance-client.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.ok(html.indexOf('staging-transport-20261111.js')<html.indexOf('backup-maintenance-client.js'));
 assert.ok(html.indexOf('backup-maintenance-client.js')<html.indexOf('app.js?v='));
 const f=fixture('en',root),wrapped=f.window.fetch.bind(f.window);
 const api='https://ooclsrndeygojtofuyte.supabase.co/functions/v1/freight-api-release-'+'a'.repeat(32);
 f.window.fetch=(input,init)=>wrapped(typeof input==='string'&&input.startsWith('/api/')?api+input:input,init);
 await assert.rejects(f.window.fetch('/api/quote',{method:'POST'}),e=>e.code==='BACKUP_MAINTENANCE');
 assert.equal(f.body.children.length,1);
 f.setNext(new Response(JSON.stringify({protocol:'freight-backup-admission-v1',maintenance:false})));
 await f.listeners.focus();
 assert.equal(f.body.children.length,0);
 assert.deepEqual(f.calls.map(x=>x.input),[api+'/api/quote',api+'/api/backup-maintenance']);
});
