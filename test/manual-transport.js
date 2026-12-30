/*
 * Personal, shared Staging lane, separated from the locked automated QA lane.
 * This script is only loaded by /test/manual/ (never by /test/ or Production).
 * No new credentials; the existing Staging account remains authoritative.
 */
(()=>{
 'use strict';
 if(!/^(?:\/freight-quotes-web\/test\/manual\/|\/test\/manual\/)$/.test(location.pathname))throw Error('MANUAL_STAGE_WRONG_PATH');
 if(window.__stagingTransportInstalled)throw Error('DUPLICATE_STAGING_TRANSPORT');
 window.__stagingTransportInstalled=true;
 const original=window.fetch.bind(window), host='https://ibclzdkxiozbzmniiygv.supabase.co', prefix='/functions/v1/freight-api';
 const appPath=location.pathname, parentPath=appPath.slice(0,-'manual/'.length);
 const parentAssets=new Set(['site-status.json','protocol-font.ttf','alignment-role-help.json','production-release-manifest.json']);
 const blocked='ooclsrndeygojtofuyte.supabase.co';
 const deny=code=>Promise.reject(Error(code));
 window.fetch=function(input,init){
  let url; try { url=new URL(input instanceof Request?input.url:String(input),document.baseURI); } catch { return deny('MANUAL_STAGE_BAD_URL'); }
  if(url.hostname===blocked)return deny('PRODUCTION_API_BLOCKED');
  if(url.origin===location.origin&&url.pathname.startsWith('/api/'))url=new URL(host+prefix+url.pathname+url.search);
  if(url.origin===host){
   if(!url.pathname.startsWith(prefix+'/'))return deny('NON_MANUAL_STAGING_API_BLOCKED');
   url.searchParams.set('forceFunctionRegion','eu-central-1');
   const rewritten=input instanceof Request?new Request(url.href,input):url.href;
   // Reject cross-origin redirects: a manual account must stay in its own Staging API.
   return original(rewritten,{...init,redirect:'error'});
  }
  // Auth headers must never accompany static or external resource requests.
  const headers=new Headers(input instanceof Request?input.headers:undefined);
  if(init?.headers)for(const [key,value] of new Headers(init.headers))headers.set(key,value);
  if(headers.has('authorization')||headers.has('x-freight-preview-login'))return deny('MANUAL_STAGE_AUTH_DESTINATION_BLOCKED');
  // Resolve only known public runtime assets in the parent Staging directory.
  // Keep the document base at /test/manual/ so hash/query navigation and reload never escape.
  if(url.origin===location.origin&&url.pathname.startsWith(appPath)&&parentAssets.has(url.pathname.slice(appPath.length))){
   const method=(init?.method||(input instanceof Request?input.method:'GET')).toUpperCase();
   if(method!=='GET'&&method!=='HEAD')return deny('MANUAL_STAGE_STATIC_METHOD_BLOCKED');
   url.pathname=parentPath+url.pathname.slice(appPath.length);
   return original(input instanceof Request?new Request(url.href,input):url.href,init);
  }
  return original(input,init);
 };
 Object.defineProperty(window,'__freightDeadlineOnlyHandoff',{value:true});
})();
