// Run only the unmodified integration tests of the exact reviewed Backend checkout.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {readQaStagingLock} from './locked-qa-owner-staging-lock.mjs';
const approved=new Set(['final-settlement-integration.mjs','shipment-list-read-integration.mjs']);
const retired='b19d1d0a358ddc0ff5b2ab7f672830c863c2555c';
export function integrationCommand(candidate,name,expected){
  assert.ok(approved.has(name),'UNKNOWN_BACKEND_INTEGRATION_TEST');
  const cwd=resolve(candidate);
  const head=execFileSync('git',['-C',cwd,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
  assert.equal(head,expected,'LOCKED_BACKEND_SOURCE_MISMATCH');
  assert.notEqual(head,retired,'RETIRED_BACKEND_INTEGRATION_CANDIDATE');
  return {cwd,args:['tests/'+name]};
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
  const [dir,name,...extra]=process.argv.slice(2);
  assert.ok(dir&&name&&extra.length===0);
  const lock=readQaStagingLock(process.env,resolve(import.meta.dirname,'../..'));
  const {cwd,args}=integrationCommand(dir,name,lock.backendSha);
  execFileSync(process.execPath,args,{cwd,stdio:'inherit'});
}
