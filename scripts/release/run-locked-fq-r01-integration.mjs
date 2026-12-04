// Exact FQ-R01 test-only fixture repair. Never change the locked source tree,
// runtime files, business assertions or the migration package.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,rmSync,lstatSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {readLock} from './locked-release.mjs';
export const lockedBackend='b19d1d0a358ddc0ff5b2ab7f672830c863c2555c';
const linkedAwardMigration='staging/linked-auction-award/award-history-candidate.sql';
const linkedAwardBlob='554a1841c130234a36b0dfce8e3eb3b3d7ae7d01';
export const sources=Object.freeze({
 'final-settlement-integration.mjs':'d291a28d09b8a5464242661bb54cf3d2d2b5dde7',
 'shipment-list-read-integration.mjs':'332c888bcdb6866ec641a1f2666900561d4846ab'
});
const hash=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const replaceOnce=(text,old,next)=>{
 assert.equal(text.split(old).length,2,'FQ_R01_FIXTURE_ANCHOR_MISMATCH');
 return text.replace(old,()=>next);
};
export function repairFixture(name,bytes){
 assert.ok(Object.hasOwn(sources,name),'FQ_R01_UNKNOWN_INTEGRATION_TEST');
 assert.equal(hash(bytes),sources[name],'FQ_R01_FIXTURE_SOURCE_MISMATCH');
 let text=bytes.toString('utf8');
 const old=name==='final-settlement-integration.mjs'
  ?"const files=readdirSync('supabase/migrations').filter(x=>x.endsWith('.sql')).sort();await sql.begin(async db=>{for(const f of files)await db.unsafe(readFileSync('supabase/migrations/'+f,'utf8'));});"
  :"await sql.begin(async db=>{for(const f of readdirSync('supabase/migrations').filter(x=>x.endsWith('.sql')).sort())await db.unsafe(readFileSync('supabase/migrations/'+f,'utf8'));});";
 text=replaceOnce(text,old,old+String.raw`
 // Match the schema rehearsal: install the linked-auction guard before FQ-R01 updates it.
 const linkedAwardSql=readFileSync(${JSON.stringify(linkedAwardMigration)},'utf8');
 const fqR01Migration=execFileSync('python3',['scripts/release/fq-r01-transition.py'],{encoding:'utf8'});
 const begin='BEGIN;\n',commit='COMMIT;\n';
 assert.ok(fqR01Migration.startsWith(begin)&&fqR01Migration.endsWith('\n'+commit),'FQ_R01_TRANSACTION_BOUNDARY_DRIFT');
 await sql.begin(async db=>{
  await db.unsafe(linkedAwardSql);
  await db.unsafe(fqR01Migration.slice(begin.length,-commit.length));
 });
 assert.equal(Number((await sql.unsafe("SELECT count(*) FROM information_schema.columns WHERE table_schema='freight' AND table_name IN ('shipment_task2_route','shipment_task2_events','shipment_task2_acts') AND column_name='award_id'"))[0].count),3,'FQ_R01_TEST_SCHEMA_INCOMPLETE');`);
 if(name==='shipment-list-read-integration.mjs'){
  for(const [old,next] of [
   ["insert('shipment_task2_events',{order_code:order,actor:carrier","insert('shipment_task2_events',{order_code:order,award_id:award,actor:carrier"],
   ["insert('shipment_task2_acts',{order_code:'PERF-1',actor:","insert('shipment_task2_acts',{order_code:'PERF-1',award_id:'award-1',actor:"],
   ["insert('shipment_task2_events',{order_code:'PERF-1',actor:","insert('shipment_task2_events',{order_code:'PERF-1',award_id:'award-1',actor:"],
   ["insert('shipment_task2_events',{order_code:'PERF-2',actor:","insert('shipment_task2_events',{order_code:'PERF-2',award_id:'award-2',actor:"]
  ])text=replaceOnce(text,old,next);
 }
 return text;
}
function main(){
 const [dir,name,...extra]=process.argv.slice(2);
 assert.ok(dir&&Object.hasOwn(sources,name)&&extra.length===0);
 const candidate=resolve(dir),git=(...args)=>execFileSync('git',['-C',candidate,...args],{encoding:'utf8'}).trim();
 const head=git('rev-parse','HEAD');
 assert.equal(head,readLock(resolve(import.meta.dirname,'../../release-lock.json')).backendSha,'LOCKED_BACKEND_SOURCE_MISMATCH');
 if(head!==lockedBackend){
  // Non-FQ-R01 versions retain their original integration harness.
  execFileSync(process.execPath,['tests/'+name],{cwd:candidate,stdio:'inherit'});
  return;
 }
 assert.equal(git('diff','--name-only','HEAD','--','src','supabase','staging/fq-r01',linkedAwardMigration,'scripts/release/fq-r01-transition.py','tests/'+name),'','FQ_R01_LOCKED_SOURCE_DIRTY');
 assert.equal(hash(readFileSync(join(candidate,linkedAwardMigration))),linkedAwardBlob,'FQ_R01_LINKED_AWARD_SOURCE_MISMATCH');
 const source=join(candidate,'tests',name);
 assert.ok(lstatSync(source).isFile()&&!lstatSync(source).isSymbolicLink());
 assert.equal(git('rev-parse','HEAD:tests/'+name),sources[name]);
 const generated=join(dirname(source),'.fq-r01-reviewed-'+name);
 const patched=repairFixture(name,readFileSync(source));
 writeFileSync(generated,patched,{flag:'wx',mode:0o600});
 try{
  console.log('FQ_R01_REVIEWED_TEST_FIXTURE',JSON.stringify({name,sourceBlob:sources[name],generatedBlob:hash(Buffer.from(patched)),backendSha:head}));
  execFileSync(process.execPath,[generated],{cwd:candidate,stdio:'inherit'});
 }finally{rmSync(generated);}
 assert.equal(hash(readFileSync(source)),sources[name],'FQ_R01_ORIGINAL_TEST_CHANGED');
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))main();
