// Activated only by the protected QA runner after dedicated API attestation.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {extname} from 'node:path';
import {digest,stagingUrl} from './locked-release.mjs';
import {task25,task25DeploymentFromReceipt} from './locked-qa-task25.mjs';

const qaOrigin='https://'+task25.project+'.supabase.co';
const productionOrigin='https://ooclsrndeygojtofuyte.supabase.co';
const sharedPrefix='/functions/v1/freight-api-qa-'+task25.gatewayRun;
const dedicatedPrefix='/functions/v1/'+task25.api;
const prefix=new URL(task25.browserSite).pathname;
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
 '.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'};

export function task25Transport(receipt,readAsset,send=fetch){
 const deploymentId=task25DeploymentFromReceipt(receipt);
 return async (input,init)=>{
  const req=new Request(input,init),url=new URL(req.url);
  if(url.origin===productionOrigin)throw Error('TASK25_PRODUCTION_ACCESS_BLOCKED');
  if(url.origin===qaOrigin){
   if(url.pathname.startsWith('/functions/v1/'+task25.broker+'/')||url.pathname==='/functions/v1/'+task25.broker)
    return send(req,{redirect:'error'});
   if(url.pathname.startsWith(sharedPrefix+'/'))url.pathname=dedicatedPrefix+url.pathname.slice(sharedPrefix.length);
   if(!url.pathname.startsWith(dedicatedPrefix+'/'))throw Error('TASK25_SHARED_QA_ACCESS_BLOCKED');
   const path=url.pathname.slice(dedicatedPrefix.length);
   if(path!=='/health'&&!path.startsWith('/api/'))throw Error('TASK25_UNREVIEWED_API_PATH');
   url.searchParams.set('forceFunctionRegion',task25.region);
   const forward=new Request(url,req);
   forward.headers.set('x-freight-qa-deployment',deploymentId);
   return send(forward,{redirect:'error'});
  }
  const local=url.origin===new URL(task25.browserSite).origin;
  const compatibility=url.origin===new URL(stagingUrl).origin&&url.pathname.startsWith(prefix);
  if(local||compatibility){
   if(req.method!=='GET'||!url.pathname.startsWith(prefix)||req.headers.has('authorization'))
    throw Error('TASK25_STATIC_REQUEST_BLOCKED');
   const name=decodeURIComponent(url.pathname.slice(prefix.length))||'index.html';
   if(name.split('/').some(part=>!part||part==='.'||part==='..'||!(/^[A-Za-z0-9_.-]+$/).test(part)))
    throw Error('TASK25_STATIC_PATH_BLOCKED');
   const bytes=name==='active-runtime-pair.json'?
    Buffer.from(JSON.stringify(receipt.activeRuntimePair,null,2)+'\n'):readAsset(name);
   if(!bytes)return new Response(null,{status:404});
   const expected=receipt.activeRuntimePair.assets[name];
   if(expected&&digest(bytes)!==expected)throw Error('TASK25_FRONTEND_BYTES_MISMATCH');
   return new Response(bytes,{headers:{'content-type':types[extname(name)]||'application/octet-stream','cache-control':'no-store'}});
  }
  return send(req);
 };
}

if(process.env.QA_TASK25_ROUTE==='true'){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REF!=='refs/heads/main'||
    process.env.GITHUB_WORKFLOW_REF!=='hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main')
  throw Error('TASK25_PROTECTED_TRANSPORT_REQUIRED');
 const receipt=JSON.parse(readFileSync(process.env.QA_BROWSER_BACKEND_PROOF_FILE,'utf8'));
 const source=process.env.QA_LOCKED_FRONTEND_DIR;
 const readAsset=name=>{
  try{return execFileSync('git',['-C',source,'show',receipt.frontendSha+':test/'+name],{maxBuffer:32*1024*1024,stdio:['ignore','pipe','ignore']});}
  catch(error){if(error.status===128)return null;throw error;}
 };
 globalThis.fetch=task25Transport(receipt,readAsset);
}
