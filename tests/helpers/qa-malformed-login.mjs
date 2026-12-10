// Keep the retired local smoke's malformed-login rejection in standard isolated QA.
// No real credential or existing login is used. This is HTTP evidence, not a DB census.
export async function verifyMalformedQaLogin(request) {
 const result=await request('/api/auth',{
  action:'login',login:'qa-invalid-format@example.invalid',password:'synthetic-non-credential'
 },undefined,{redirect:'error'});
 const data=result?.data;
 if(result?.status!==400||result.setCookiePresent!==false||!data||typeof data!=='object'||
   Array.isArray(data)||data.ok===true||typeof data.error!=='string'||!data.error.trim()||
   Object.hasOwn(data,'sessionToken'))throw Error('QA_MALFORMED_LOGIN_NOT_DENIED');
 return {result:'PASS',status:400,sessionCredentialIssued:false};
}
