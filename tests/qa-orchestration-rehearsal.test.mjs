// Real child processes, real files, isolated loopback API fixtures.
// This is offline infrastructure rehearsal, never protected business E2E.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {executeChecks} from '../scripts/release/qa-dependency-planner.mjs';

const worker = [
 "import {writeFile,open,readFile,unlink} from 'node:fs/promises';",
 "import assert from 'node:assert/strict';",
 "const [url,identity,id,output,resource,fail]=process.argv.slice(1);",
 "let lease; try {",
 " if(resource!=='-')lease=await open(resource,'wx');",
 " const response=await fetch(url+'/fixture',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identity,id})});",
 " assert.equal(response.status,200);assert.equal((await response.json()).identity,identity);",
 " await new Promise(resolve=>setTimeout(resolve,80));",
 " if(fail==='true')process.exitCode=7;",
 " else await writeFile(output,JSON.stringify({identity,id,result:'PASS'}),{flag:'wx'});",
 "} finally {if(lease){await lease.close();await unlink(resource);}}",
].join('\n');

async function candidate(identity){
 const calls=[];
 const server=createServer(async(req,res)=>{
  let bytes='';for await(const chunk of req)bytes+=chunk;
  let input;try{input=JSON.parse(bytes)}catch{res.writeHead(400).end();return;}
  if(req.method!=='POST'||req.url!=='/fixture'||input.identity!==identity||!input.id.startsWith(identity.slice(0,1).toUpperCase()+'_')){res.writeHead(403).end();return;}
  calls.push(input.id);res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({identity}));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 return {identity,calls,url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(resolve=>server.close(resolve))};
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
test('two isolated candidates, actual overlapping processes, shared resource lease, intentional failure and targeted resume',async()=>{
 const root=await mkdtemp(join(tmpdir(),'freight-qa-rehearsal-'));
 const a=await candidate('a'.repeat(40)),b=await candidate('b'.repeat(40));
 const graph=[
  {id:'A_READ',needs:[],resources:[]},
  {id:'B_READ',needs:[],resources:[]},
  {id:'A_SHARED',needs:['A_READ'],resources:['shared-lease']},
  {id:'B_SHARED',needs:['B_READ'],resources:['shared-lease']},
  {id:'A_JOIN',needs:['A_SHARED'],resources:[]},
  {id:'B_JOIN',needs:['B_SHARED'],resources:[]}
 ];
 const receipt=id=>join(root,id+'.json');
 const started=[];
 async function run({id,resources},fail){
  const c=id.startsWith('A_')?a:b;started.push(id);
  const args=['--input-type=module','-e',worker,c.url,c.identity,id,receipt(id),resources.length?join(root,'shared.lock'):'-',String(fail&&id==='A_SHARED')];
  const code=await new Promise(resolve=>{
   const child=spawn(process.execPath,args,{stdio:['ignore','ignore','pipe'],env:{PATH:process.env.PATH}});
   let error='';child.stderr.on('data',v=>error+=v);
   child.once('error',()=>resolve(-1));child.once('close',code=>{if(code!==0&&code!==7)console.error('QA_REHEARSAL_CHILD_FAILURE',id,error.slice(0,500));resolve(code);});
  });
  if(code!==0)return 'failure';
  const parsed=JSON.parse(await readFile(receipt(id),'utf8'));
  assert.deepEqual(parsed,{identity:c.identity,id,result:'PASS'});return 'success';
 }
 try{
  const first=await executeChecks(graph,c=>run(c,true),{maxParallel:2});
  assert.deepEqual(first.results,{A_READ:'success',B_READ:'success',A_SHARED:'failure',B_SHARED:'success',A_JOIN:'blocked',B_JOIN:'success'});
  assert.equal(first.complete,false);
  const x=first.timings.A_READ,y=first.timings.B_READ;
  assert.ok(Math.min(x.finishedMs,y.finishedMs)>Math.max(x.startedMs,y.startedMs),'QA_NO_REAL_PROCESS_OVERLAP');
  const m=first.timings.A_SHARED,n=first.timings.B_SHARED;
  assert.ok(m.finishedMs<=n.startedMs||n.finishedMs<=m.startedMs,'QA_SHARED_RESOURCE_COLLISION');
  assert.deepEqual(a.calls.sort(),['A_READ','A_SHARED']);
  assert.deepEqual(b.calls.sort(),['B_JOIN','B_READ','B_SHARED']);
  const successful=Object.keys(first.results).filter(id=>first.results[id]==='success');
  const retained=Object.fromEntries(await Promise.all(successful.map(async id=>[id,digest(await readFile(receipt(id)))])));
  started.length=0;
  const second=await executeChecks(graph,c=>run(c,false),{maxParallel:2,reusableSuccesses:successful});
  assert.deepEqual(started,['A_SHARED','A_JOIN']);
  assert.deepEqual(second.reused,successful);
  assert.equal(second.complete,true);assert.equal(second.releaseAuthorized,false);
  for(const id of successful)assert.equal(digest(await readFile(receipt(id))),retained[id]);
  assert.deepEqual(b.calls.sort(),['B_JOIN','B_READ','B_SHARED']);
  assert.deepEqual(a.calls.sort(),['A_JOIN','A_READ','A_SHARED','A_SHARED']);
  console.log('QA_OFFLINE_ORCHESTRATION_REHEARSAL',JSON.stringify({candidates:2,first:first.counts,retry:started,retained:successful,final:second.counts,elapsedMs:first.elapsedMs+second.elapsedMs,releaseAuthorized:false}));
 }finally{await Promise.all([a.close(),b.close()]);await rm(root,{recursive:true,force:true});}
});
test('invalid graph is rejected before any expensive child is started',async()=>{
 let launched=0;
 await assert.rejects(executeChecks([{id:'A',needs:['B'],resources:[]},{id:'B',needs:['A'],resources:[]}],async()=>{launched++;return 'success';}),/QA_DEPENDENCY_CYCLE/);
 assert.equal(launched,0);
});
