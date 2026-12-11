import {createHash} from 'node:crypto';
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {task25} from './locked-qa-task25.mjs';
import {task25ProbeFixture} from './task25-probe-upload.mjs';
import {cleanupTask25Probe,task25StorageServiceHeaders} from './task25-probe-physical.mjs';

const sourceHashes = {
  'index.ts':'4df977a8a3c3459b4235fd0b907b60fc9d3033ab810c57f5fd94f65313394fbd',
  'policy.mjs':'0e3d602858b9f09a764500829521c07dde8ea510b4ae6a46fb32e24d99762b26',
  'deno.json':'44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
};
const sha256 = data => createHash('sha256').update(data).digest('hex');

function replaceOnce(code, before, after) {
  if (code.split(before).length !== 2) throw Error('TASK25_UNREVIEWED_BROKER_LAYOUT');
  return code.replace(before, () => after);
}

export function buildBroker(source) {
  if (source?.version !== 10 || source.slug !== 'freight-qa-credential-broker' ||
      source.ezbr_sha256 !== '4750136dbb2d038c6a7e281d92d3b3ba6f836b82bbe45338c776f6bc86cf41b8' ||
      !source.files || Object.keys(source.files).length !== Object.keys(sourceHashes).length ||
      Object.entries(sourceHashes).some(([name,hash]) =>
        typeof source.files[name] !== 'string' || sha256(source.files[name]) !== hash)) {
    throw Error('TASK25_UNVERIFIED_BROKER_SOURCE');
  }
  let entry = source.files['index.ts'];
  const replace = (before,after) => { entry = replaceOnce(entry,before,after); };
  replace("const schema='freight_qa_rc20261110';",
    `import {task25,matchesTask25Pair,assertTask25Health,task25FunctionUrl} from './locked-qa-task25.mjs';
const schema=task25.schema;
${task25ProbeFixture.toString()}
${task25StorageServiceHeaders.toString()}
${cleanupTask25Probe.toString()}`);
  replace("identity=verifyWorkflowClaims(payload);",`identity=verifyWorkflowClaims(payload);
  if(!['workflow_dispatch','schedule'].includes(payload.event_name)||payload.actor!=='hakaru4i-afk'||String(payload.actor_id)!=='349383214')
    return reply({error:'QA_WORKFLOW_REJECTED'},403);
  identity={...identity,eventName:payload.event_name};`);
  replace("  const actor=actorIdentity(body.actor);",`  const probe = body.probe === true;
  const brokerDeploymentId=Deno.env.get('DENO_DEPLOYMENT_ID');
  if(!brokerDeploymentId || body.brokerDeploymentId !== brokerDeploymentId)
    return reply({error:'QA_BROKER_REVISION_MISMATCH'},409);
  if(probe && (identity.eventName !== 'workflow_dispatch' || body.actor !== 'owner' ||
    !['issue','finish','cleanup_probe'].includes(body.action) ||
    (identity.attempt !== 1 && body.action === 'issue')))
    return reply({error:'QA_PROBE_SCOPE_REJECTED'},403);
  const recovering=probe && identity.attempt !== 1;
  if(recovering) identity={...identity,attempt:1};
  const probeFixture=probe ? await task25ProbeFixture(identity.runId) : null;
  const actor=actorIdentity(body.actor);`);
  replace("  const seed=Deno.env.get('FREIGHT_QA_CREDENTIAL_SEED');",`  // A request cannot select a lane. Live health and the signed workflow's own
  // immutable lock must match the configured candidate before any issuance.
  if(Object.hasOwn(body,'schema')||Object.hasOwn(body,'qaDataSchema')||
     typeof body.deploymentId!=='string')return reply({error:'QA_TARGET_REJECTED'},409);
  if(body.action!=='finish'&&!(probe&&body.action==='cleanup_probe')){
   try {
    const lockUrl='https://raw.githubusercontent.com/hakaru4i-afk/freight-quotes-web/'+identity.sha+'/release-lock.json';
    const healthUrl=task25FunctionUrl(task25.api);
    healthUrl.pathname+='/health';
    const options={cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)};
    const [lock,health]=await Promise.all([fetch(lockUrl,options),fetch(healthUrl,options)]);
    if(!lock.ok||!health.ok||!matchesTask25Pair(await lock.json()))throw Error('QA_LOCK_MISMATCH');
    assertTask25Health(await health.json(),body.deploymentId);
   }catch{return reply({error:'QA_TARGET_REJECTED'},409);}
  }
  const seed=Deno.env.get('FREIGHT_QA_CREDENTIAL_SEED');`);
  replace("update('freight-qa-v1|'+", "update(schema+'|freight-qa-v1|'+");
  replace("'SET LOCAL ROLE freight_qa_rc20261110_runner'", "'SET LOCAL ROLE '+task25.role");
  replace("hashtextextended('qa-credential-broker:'||$1,0))\",[actor.actor]",
    "hashtextextended('qa-credential-broker:'||$1,0))\",[schema+':'+actor.actor]");
  replace('SELECT run_id,attempt,expires_at,closed','SELECT run_id,attempt,workflow_sha,expires_at,closed');
  replace("lease?.attempt===identity.attempt;","lease?.attempt===identity.attempt&&lease?.workflow_sha===identity.sha;");
  replace("    if(!same)return reply({error:'QA_LEASE_MISMATCH'},409);",`    if(!same){
     if(lease && (BigInt(lease.run_id)>BigInt(identity.runId) || (lease.run_id===identity.runId&&lease.workflow_sha!==identity.sha)))
       return reply({error:'QA_LEASE_REPLACED'},409);
     if(lease&&!lease.closed&&new Date(lease.expires_at)>new Date())return reply({error:'QA_LEASE_MISMATCH'},409);
     // Close a recorded issue intent even if the request never reached this transaction.
     // The actor advisory lock prevents a delayed issue from recreating the lease.
     await tx.unsafe('INSERT INTO '+schema+'.ci_credential_leases(actor,run_id,attempt,workflow_sha,expires_at,closed) VALUES($1,$2,$3,$4,clock_timestamp(),true) ON CONFLICT(actor) DO UPDATE SET run_id=EXCLUDED.run_id,attempt=EXCLUDED.attempt,workflow_sha=EXCLUDED.workflow_sha,expires_at=EXCLUDED.expires_at,closed=true',[actor.actor,identity.runId,identity.attempt,identity.sha]);
     if(!probe)return reply({ok:true,closed:true,qaDataSchema:schema,brokerDeploymentId});
    }`);
  replace("if(!lease.closed){", "if(lease&&!lease.closed&&same){");
  replace("return reply({ok:true,login:actor.login,password", "return reply({brokerDeploymentId,ok:true,login:actor.login,password");
  replace("   if(same&&lease.closed)return reply({error:'QA_LEASE_CLOSED'},409);",`   if(same&&lease.closed)return reply({error:'QA_LEASE_CLOSED'},409);
   if(actor.actor==='owner'){
    const [pending]=await tx.unsafe("SELECT order_code FROM "+schema+".order_access WHERE order_code ~ '^QA-CI-[1-9][0-9]{0,17}-TASK25-PROBE$' LIMIT 1");
    if(pending && (!probe || pending.order_code!==probeFixture.order || !same))
      return reply({error:'QA_PROBE_RECOVERY_REQUIRED'},409);
    if(probe && !pending)
      await tx.unsafe('INSERT INTO '+schema+'.order_access(order_code,access_token) VALUES($1,$2)',[probeFixture.order,crypto.randomUUID()+crypto.randomUUID()]);
   }`);
  for (const anchor of ['ok:true,login:actor.login','ok:true,fixtureExpired:true']) {
    replace(anchor,anchor+',qaDataSchema:schema'+(anchor.startsWith('ok:true,fixtureExpired')?',brokerDeploymentId':''));
  }
  replace("   if(body.action==='finish'){",`   if(body.action==='cleanup_probe'){
    if(!probe||!same||!lease.closed)return reply({error:'QA_PROBE_CLOSED_LEASE_REQUIRED'},409);
    const physical=await cleanupTask25Probe({tx,schema,bucket:task25.bucket,project:task25.project,
      fixture:probeFixture,runId:identity.runId,readEnv:name=>Deno.env.get(name),
      requireVisible:recovering||body.requireObject===true});
    return reply({...physical,ok:true,closed:true,qaDataSchema:schema,brokerDeploymentId});
   }
   if(body.action==='finish'){`);
  replace("'issue','finish','expire_fixture_deadline'", "'issue','finish','expire_fixture_deadline','cleanup_probe'");
  replace("    return reply({ok:true,closed:true});",`    if(probe){
     await tx.unsafe('UPDATE '+schema+'.accounts SET password_hash=$1,salt=$2 WHERE user_id=$3',[passwordHash,salt,account.user_id]);
     await tx.unsafe('DELETE FROM '+schema+'.sessions WHERE user_id=$1',[account.user_id]);
     return reply({ok:true,closed:true,qaDataSchema:schema,brokerDeploymentId});
    }
    return reply({ok:true,closed:true,qaDataSchema:schema,brokerDeploymentId});`);
  if (entry.includes('freight_qa_rc20261110')) throw Error('TASK25_OLD_DATABASE_SCOPE');
  return {...source.files,'index.ts':entry};
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [input,output] = process.argv.slice(2);
  if (!input || !output) throw Error('Usage: prepare-task25-qa-broker.mjs SOURCE_JSON OUTPUT_DIRECTORY');
  const files = buildBroker(JSON.parse(readFileSync(input,'utf8')));
  mkdirSync(output,{mode:0o700});
  for (const [name,value] of Object.entries(files)) writeFileSync(join(output,name),value,{flag:'wx',mode:0o600});
  const helper = join(output,'locked-qa-task25.mjs');
  copyFileSync(new URL('./locked-qa-task25.mjs',import.meta.url),helper);
  const hashes=Object.fromEntries([...Object.keys(files),'locked-qa-task25.mjs'].sort()
    .map(name=>[name,sha256(readFileSync(join(output,name)))]));
  console.log(JSON.stringify({project:task25.project,slug:task25.broker,verifyJwt:false,hashes},null,2));
}
