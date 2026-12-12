// Diagnostic only. Presence of any Set-Cookie still rejects the response.
export function classifyQaResponseCookies(headers) {
 const unknown={cookieClassificationAvailable:false,applicationSessionCookiePresent:false,otherCookiePresent:false};
 if(!headers.has('set-cookie')) return {...unknown,cookieClassificationAvailable:true};
 if(typeof headers.getSetCookie!=='function') return unknown;
 const cookies=headers.getSetCookie();
 if(!cookies.length) return unknown;
 let app=false, other=false;
 for(const cookie of cookies){
  const first=cookie.split(';',1)[0], separator=first.indexOf('=');
  const name=separator>0?first.slice(0,separator).trim():'';
  if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) return unknown;
  if(name==='freight_session') app=true;
  else other=true;
 }
 return {cookieClassificationAvailable:true,applicationSessionCookiePresent:app,otherCookiePresent:other};
}

// Keep the retired local smoke's malformed-login rejection in standard isolated QA.
// No real credential or existing login is used. This is HTTP evidence, not a DB census.
export function requestMalformedQaLogin(request) {
 return request('/api/auth',{
  action:'login',login:'qa-invalid-format@example.invalid',password:'synthetic-non-credential'
 },undefined,{redirect:'error'});
}

export async function verifyMalformedQaLogin(request, onFailure = () => {}) {
 const result=await requestMalformedQaLogin(request);
 const data=result?.data;
 const flags = {
  statusIs400: result?.status === 400,
  cookieAbsent: result?.setCookiePresent === false,
  jsonObject: !!data && typeof data === 'object' && !Array.isArray(data),
  okIsTrue: data?.ok === true,
  errorNonEmptyString: typeof data?.error === 'string' && !!data.error.trim(),
  ownSessionToken: !!data && typeof data === 'object' && Object.hasOwn(data, 'sessionToken'),
 };
 if(!flags.statusIs400||!flags.cookieAbsent||!flags.jsonObject||flags.okIsTrue||
    !flags.errorNonEmptyString||flags.ownSessionToken) {
  const cookies=result?.cookieEvidence;
  const classificationAvailable=cookies?.cookieClassificationAvailable===true;
  onFailure(Object.freeze({...flags,cookieClassificationAvailable:classificationAvailable,
   applicationSessionCookiePresent:classificationAvailable&&cookies.applicationSessionCookiePresent===true,
   otherCookiePresent:classificationAvailable&&cookies.otherCookiePresent===true,
  }));
  throw Error('QA_MALFORMED_LOGIN_NOT_DENIED');
 }
 return {result:'PASS',status:400,sessionCredentialIssued:false};
}
