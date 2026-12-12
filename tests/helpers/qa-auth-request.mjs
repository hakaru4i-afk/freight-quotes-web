import {task25} from '../../scripts/release/locked-qa-task25.mjs';

const base='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110';

export function qaAuthRequest({dedicated, diagnostic=false, send=(...args)=>fetch(...args)}) {
 return async function request(route,body,token,{redirect}={}) {
  const url=new URL(base+route);
  if(dedicated)url.searchParams.set('forceFunctionRegion',task25.region);
  const response=await send(url.href,{
   method:body?'POST':'GET',
   headers:{Origin:'https://hakaru4i-afk.github.io','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
   body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(45000),redirect
  });
  const result={status:response.status,requestId:response.headers.get('x-freight-request-id'),
   setCookiePresent:response.headers.has('set-cookie')};
  try { result.data=await response.json(); }
  catch(error) {
   if(!diagnostic||!(error instanceof SyntaxError))throw error;
   result.jsonParsed=false;
  }
  return result;
 };
}
