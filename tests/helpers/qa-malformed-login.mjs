// Keep the retired local smoke's malformed-login rejection in standard isolated QA.
// No real credential or existing login is used. This is HTTP evidence, not a DB census.
export async function verifyMalformedQaLogin(request, onFailure = () => {}) {
 const result=await request('/api/auth',{
  action:'login',login:'qa-invalid-format@example.invalid',password:'synthetic-non-credential'
 },undefined,{redirect:'error'});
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
  onFailure(Object.freeze(flags));
  throw Error('QA_MALFORMED_LOGIN_NOT_DENIED');
 }
 return {result:'PASS',status:400,sessionCredentialIssued:false};
}
