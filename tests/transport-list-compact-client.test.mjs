import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const list='/api/transport-applications?view=compact';
for(const file of ['app.js','test/app.js']){
 const raw=readFileSync(new URL('../'+file,import.meta.url));
 const source=raw.toString();
 const html=readFileSync(new URL('../'+file.replace('app.js','index.html'),import.meta.url),'utf8');
 const badge=source.slice(source.indexOf('function Xy({role:i})'),source.indexOf('function fd({role:i,claims'));
 const i=source.indexOf('function fd({role:i,claims'),j=source.indexOf('function Ky({ item: i',i);
 const workspace=source.slice(i,j);
 const k=source.indexOf('}function ',j)+1,detail=source.slice(j,k);
 test(file+' both list consumers use the same compact URL; detail passes only immutable identity',()=>{
  assert.equal((source.match(/Ze\("\/api\/transport-applications\?view=compact"\)/g)||[]).length,2);
  assert.ok(badge.includes('Ze("'+list+'")'));assert.ok(workspace.includes('Ze("'+list+'")'));
  assert.ok(detail.includes('Ze("/api/transport-applications?" + _f(i))'));
  assert.deepEqual([...new Set([...detail.matchAll(/(?<![\w.])i\??\.([\w]+)/g)].map(m=>m[1]))].sort(),['award_id','source_id','source_kind']);
  assert.ok(workspace.includes('E.items||[]'));assert.ok(badge.includes('u.items||[]'));
  assert.ok(workspace.includes('Array.isArray(E.approvalTasks)'));
  const sha=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
  assert.ok(html.includes('app.js?v='+sha.slice(0,12)));
 });
 test(file+' compact requests coalesce only for equal session and URL, never across full list/detail',async()=>{
  const start=source.indexOf('const freightReadFlights=new Map();'),end=source.indexOf('window.fetch=async',start);
  const run=vm.runInNewContext(source.slice(start,end)+';freightReadRequest');
  const calls=[];
  const request=(url,init)=>new Promise(resolve=>calls.push({url,init,resolve}));
  const read=(path,token='A')=>run(path,{},new Headers({authorization:'Bearer '+token}),path,request);
  const pending=[read(list),read(list),read(list,'B'),read('/api/transport-applications'),read('/api/transport-applications?id=1'),read('/api/transport-applications?id=1')];
  assert.equal(calls.length,5);calls.forEach(c=>c.resolve(Response.json({items:[]})));
  for(const p of pending)assert.deepEqual(await(await p).json(),{items:[]});
  const fresh=read(list);assert.equal(calls.length,6);calls[5].resolve(Response.json({items:[]}));await fresh;
 });
}

