import assert from 'node:assert/strict';
import {previousUiApiPath,previousUiSuppression} from './isolated-qa-acceptance.mjs';

export const rootIdentity=Object.freeze({
 businessVersion:'SH-01.30.87 v',
 frontendSourceCommit:'3ffe5bdb75e74aee62988899a750e483f83fa1ed',
 backendSourceCommit:'959a4e2878671add4c914c5838e5fc6f9c78cacc',
 apiFunction:'freight-api-release-5292bc5de92b71acfa79044715f464c2'
});
export const actors=Object.freeze({
 owner:['owner','/api/data'],carrierA:['carrier','/api/carrier'],carrierB:['carrier','/api/carrier'],
 ved:['logistic','/api/data'],logistic:['logistic','/api/data'],
 supplier:['supplier','/api/supplier-orders'],supplierB:['supplier','/api/supplier-orders'],
 designer:['designer','/api/supplier-orders'],content:['content','/api/pending-tasks'],
 purchasing:['purchasing','/api/pending-tasks'],certification:['certification','/api/pending-tasks']
});
export const origin='https://hakaru4i-afk.github.io';
export const prefix='/freight-quotes-web/';
export const isolated='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110';
export function verifyRootIdentity(manifest){
 assert.equal(manifest.environment,'production','ROOT_ENVIRONMENT_MISMATCH');
 assert.equal(manifest.publicationState,'PUBLISHED','ROOT_NOT_PUBLISHED');
 for(const [key,value] of Object.entries(rootIdentity))assert.equal(manifest[key],value,'SH87_ROOT_IDENTITY_MISMATCH');
}
export function verifyIsolatedRuntime(runtime){
 assert.equal(runtime?.deployment?.project,'ibclzdkxiozbzmniiygv','ROOT_DIAG_WRONG_QA_PROJECT');
 assert.equal(runtime.function,'freight-api-qa-rc20261110','ROOT_DIAG_WRONG_QA_FUNCTION');
 assert.match(runtime.backendSha,/^[a-f0-9]{40}$/,'ROOT_DIAG_INVALID_QA_SOURCE');
 assert.equal(runtime.sourceCommit,runtime.backendSha,'ROOT_DIAG_QA_SOURCE_MISMATCH');
}
export function classifyRootRequest(url,method,slug=rootIdentity.apiFunction){
 const u=new URL(url);
 const api=previousUiApiPath(u,slug);
 if(api){
  const suppressed=previousUiSuppression(method,api);
  if(suppressed)return {kind:'suppressed',reason:suppressed,api};
  if(method==='OPTIONS')return {kind:'preflight',api};
  if(method!=='GET')return {kind:'mutation',api};
  const target=new URL(isolated+api+u.search);target.searchParams.set('forceFunctionRegion','eu-central-1');
  return {kind:'isolated',api,target:target.href};
 }
 if(method!=='GET'&&method!=='HEAD')return {kind:'mutation'};
 if(u.origin===origin&&u.pathname.startsWith(prefix)&&!u.pathname.startsWith(prefix+'test/')){
  const name=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';
  assert.ok(name.split('/').every(p=>p&&p!=='.'&&p!=='..'&&/^[A-Za-z0-9_.-]+$/.test(p)),'ROOT_DIAG_INVALID_ASSET');
  return {kind:'asset',name};
 }
 if(['data:','blob:'].includes(u.protocol))return {kind:'local'};
 return {kind:'blocked'};
}
