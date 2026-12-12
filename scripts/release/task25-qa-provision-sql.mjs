import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {task25LinkedAward} from './task25-linked-award.mjs';
import {securityFixtureRehearsal} from './task25-security-rehearsal.mjs';

// Source only: operator must independently bind the protected connection to
// the staging project and confirm exclusive administration before execution.
export function task25ProvisionSql(mode='rollback',pinnedSource){
 return composeTask25Provision(mode,task25LinkedAward('rollback',pinnedSource),securityFixtureRehearsal());
}

export function composeTask25Provision(mode,award,fixtures){
 if(!['rollback','apply'].includes(mode))throw Error('TASK25_PROVISION_MODE_INVALID');
 const body=sql=>{
  const match=/^\s*BEGIN;\n([\s\S]+)\nROLLBACK;\s*$/.exec(sql);
  if(!match)throw Error('TASK25_PROVISION_TRANSACTION_SHAPE_MISMATCH');
  return match[1];
 };
 return 'BEGIN;\n'+body(award)+'\n'+body(fixtures)+
  '\n'+(mode==='apply'?'COMMIT':'ROLLBACK')+';\n';
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv.length!==3)throw Error('Pass the exact pinned Backend SQL path; this CLI is rollback-only');
 process.stdout.write(task25ProvisionSql('rollback',readFileSync(process.argv[2])));
}
