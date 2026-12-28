import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const order='SYNTHETIC-ORDER', id='SYNTHETIC-CHAT';
const chat={order_code:order,source_kind:'request',writable:true,id};
const award={order_code:order,source_kind:'request',source_id:'old-source',award_id:'old-award'};
const result=(chats=[],awards=[])=>({chats,awards});
function fixture(file,{initial=result([chat]),fresh=initial,scope=true,change=null,deny=false,lastSeq=0}={}){
 const s=readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const a=s.indexOf('function chatListScope()'),b=s.indexOf('let scanScheduled=',a),c=s.indexOf('async function loadPageChats('),e=s.indexOf('document.addEventListener("click",event=>',c);
 assert.ok(a>=0&&b>a&&c>=0&&e>c);
 const calls=[],notices=[],rendered=[],list={innerHTML:'',textContent:''},storage=new Map();
 let scheduled=0;
 const root={isConnected:true,dataset:{lwVedChatOrder:'',vedInit:'',vedChatId:''},querySelector:()=>({innerHTML:'',hidden:false})};
 const page={isConnected:true,querySelector(q){return q==='[data-vc-orders]'?list:root;}};
 const window={freightAccess:scope?{login:'ved-a',role:'ved'}:null};
 let reads=0;
 const api=async(path,body)=>{
  calls.push(body===undefined?[path]:[path,body]);
  if(path==='/api/chats'&&body===undefined){if(++reads===1){change?.(window,storage);return initial}return fresh}
  if(path==='/api/chats'&&body?.action==='open')return {id:'FRESH-OPEN'};
  if(path==='/api/chats'&&body?.action==='read')return {ok:true};
  if(path.startsWith('/api/chats?id=')){if(deny)throw Error('HTTP 403');return {writable:true,lastSeq,messages:[]}}
  throw Error('unexpected network call');
 };
 const ctx={window,sessionStorage:{getItem:k=>storage.get(k)??null},location:{pathname:'/test/'},api,trim:v=>String(v||'').trim(),renderShell(){},renderMessages:(_r,p)=>rendered.push(p),notify:(_r,m)=>notices.push(m),active:null,pageBusy:false,pageListLoaded:0,SELECTOR:'.lw-ved-chat-mount',escape:String,winnerName:()=>'',schedule:()=>{scheduled++;},console};
 const f=vm.runInNewContext(s.slice(a,b)+'\n'+s.slice(c,e)+'\n;({loadPageChats,init,chatListScope,listedWritableChatId})',ctx);
 return {calls,rendered,notices,root,page,list,window,storage,f,get scheduled(){return scheduled;},async open(){await f.loadPageChats(page);await new Promise(resolve=>setImmediate(resolve));}};
}
const normalize=v=>JSON.parse(JSON.stringify(v));
for(const file of ['lw-ved-shared-chat-20261109.js','test/lw-ved-shared-chat-20261109.js']){
 test(file+' first list and existing authorized chat: one list GET, one detail GET',async()=>{
  const x=fixture(file);await x.open();assert.deepEqual(normalize(x.calls),[['/api/chats'],['/api/chats?id='+id]]);assert.equal(x.rendered.length,1);
 });
 test(file+' opening an uncreated chat uses fresh award, never stale initial data',async()=>{
  const newAward={...award,source_id:'new-source',award_id:'new-award'};
  const x=fixture(file,{initial:result([],[award]),fresh:result([],[newAward])});await x.open();
  assert.deepEqual(normalize(x.calls),[['/api/chats'],['/api/chats'],['/api/chats',{action:'open',kind:'request',sourceId:'new-source',awardId:'new-award'}],['/api/chats?id=FRESH-OPEN']]);
 });
 test(file+' missing or ambiguous identity retains fresh resolve',async()=>{
  const x=fixture(file,{scope:false});await x.open();assert.deepEqual(normalize(x.calls),[['/api/chats'],['/api/chats'],['/api/chats?id='+id]]);
 });
 test(file+' changed login discards old list without detail or mutation',async()=>{
  const x=fixture(file,{change:w=>{w.freightAccess={login:'ved-b',role:'ved'}}});await x.open();assert.deepEqual(normalize(x.calls),[['/api/chats']]);assert.equal(x.rendered.length,0);assert.equal(x.list.innerHTML,'');assert.equal(x.scheduled,file.startsWith('test/')?1:0,'stale staging load re-evaluates the current authorized page only');
 });
 test(file+' changed preview discards old list',async()=>{
  const x=fixture(file,{change:(_w,storage)=>storage.set('freight-staging-ibclzdkxiozbzmniiygv-preview','other-preview')});await x.open();assert.deepEqual(normalize(x.calls),[['/api/chats']]);assert.equal(x.rendered.length,0);assert.equal(x.scheduled,file.startsWith('test/')?1:0,'stale staging preview re-evaluates the current authorized page only');
 });
 test(file+' read-only and unconfirmed item never reuses a list id',async()=>{
  const readOnly={...chat,writable:false};const x=fixture(file,{initial:result([readOnly]),fresh:result([readOnly])});await x.open();assert.deepEqual(normalize(x.calls),[['/api/chats'],['/api/chats'],['/api/chats?id='+id]]);assert.equal(x.rendered.length,1);
  assert.equal(x.f.listedWritableChatId(result([{...chat,writable:undefined}]),order),'');
 });
 test(file+' changed order cannot consume a stale listed selection',async()=>{
  const x=fixture(file);x.root.dataset.lwVedChatOrder='OTHER';await x.f.init(x.root,{id,order,scope:x.f.chatListScope()});assert.equal(x.calls.length,0);
 });
 test(file+' fresh detail denies access: no render and no read POST',async()=>{
  const x=fixture(file,{deny:true,lastSeq:1});await x.open();assert.deepEqual(normalize(x.calls),[['/api/chats'],['/api/chats?id='+id]]);assert.equal(x.rendered.length,0);assert.ok(x.notices.some(s=>s.includes('403')));
 });
 test(file+' explicit later click uses fresh resolution; read acknowledgement follows detail only',async()=>{
  const x=fixture(file,{lastSeq:4});x.root.dataset.lwVedChatOrder=order;await x.f.init(x.root);await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(normalize(x.calls),[['/api/chats'],['/api/chats?id='+id],['/api/chats',{action:'read',id,seq:4}]]);
 });
}

