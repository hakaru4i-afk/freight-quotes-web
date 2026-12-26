// Verification core for an independently enrolled Owner device.
// No enrollment, network write, credential generation, or release authorization.
// The pin MUST be obtained from an independently reviewed protected commit,
// never from the portal, a workflow input, the transport comment, or an env secret.
import {createHash,createPublicKey,verify as verifySignature,timingSafeEqual} from 'node:crypto';
import {approvalText,checkChallenge,repository,ownerId,ownerLogin} from './package-owner-approval.mjs';

export const protocol='FREIGHT_OWNER_PACKAGE_WEBAUTHN_V1';
const prefix=protocol+' ';
const sha256=bytes=>createHash('sha256').update(bytes).digest();
const exactKeys=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...keys].sort().join('|');
function need(valid,code){if(!valid)throw Error('PACKAGE_PASSKEY_'+code);}
function bytes(s,max,min=1){
 need(typeof s==='string'&&s.length<=Math.ceil(max*4/3)&&/^[A-Za-z0-9_-]+$/.test(s),'ENCODING');
 const b=Buffer.from(s,'base64url');
 need(b.length>=min&&b.length<=max&&b.toString('base64url')===s,'ENCODING');
 return b;
}
function parsePublicKey(s){
 const der=bytes(s,256);
 const key=createPublicKey({key:der,format:'der',type:'spki'});
 need(key.asymmetricKeyType==='ec'&&key.asymmetricKeyDetails?.namedCurve==='prime256v1','KEY_ALGORITHM');
 need(key.export({type:'spki',format:'der'}).equals(der),'KEY_ENCODING');
 return key;
}
export function validatePinnedOwnerCredential(pin){
 need(exactKeys(pin,['protocol','ownerId','repository','origin','rpId','credentialId','publicKeySpki','backupEligible']),
 'PIN_FIELDS');
 need(pin.protocol===protocol&&pin.ownerId===ownerId&&pin.repository===repository,'PIN_SCOPE');
 // A dedicated HTTPS approval origin is required (and reviewed at enrollment).
 // Do NOT permit the normal shared GitHub Pages origin or its subpaths.
 need(typeof pin.origin==='string'&&typeof pin.rpId==='string'&&pin.origin==='https://'+pin.rpId,
 'PIN_ORIGIN');
 const u=new URL(pin.origin);
 need(u.origin===pin.origin&&u.hostname===pin.rpId&&u.protocol==='https:'&&u.port===''&&
  !u.username&&!u.password&&/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(pin.rpId)&&
  !/(^|\.)github\.io$/.test(pin.rpId),'PIN_ORIGIN');
 bytes(pin.credentialId,1024);
 need(typeof pin.backupEligible==='boolean','PIN_BACKUP_ELIGIBILITY');
 parsePublicKey(pin.publicKeySpki);
 return pin;
}
export function pinnedCredentialDigest(pin){
 validatePinnedOwnerCredential(pin);
 return sha256(JSON.stringify([protocol,pin.ownerId,pin.repository,pin.origin,pin.rpId,
  pin.credentialId,pin.publicKeySpki,pin.backupEligible])).toString('hex');
}
// Bind the browser signature to the exact run attempt, source pair, issue,
// frozen package inventory, baseline, expiration and reviewed credential.
export function packagePasskeyChallenge(c,pin,now){
 checkChallenge(c,now);
 bytes(c.deviceNonce,32,32);
 return sha256(JSON.stringify([protocol,approvalText(c),c.issuedAt,c.deviceNonce,pinnedCredentialDigest(pin)]))
 .toString('base64url');
}
export function packagePasskeyRequest(c,pin,now){
 const challenge=packagePasskeyChallenge(c,pin,now);
 return {protocol,challenge,rpId:pin.rpId,credentialId:pin.credentialId,
  approvalText:approvalText(c),expiresAt:c.issuedAt+20*60*1000};
}
export function verifyPackagePasskeyAssertion(c,pin,assertion,now){
 const expectedChallenge=packagePasskeyChallenge(c,pin,now);
 try{
  need(exactKeys(assertion,['credentialId','clientDataJSON','authenticatorData','signature']),'ASSERTION_FIELDS');
  need(assertion.credentialId===pin.credentialId,'CREDENTIAL_ID');
  bytes(assertion.credentialId,1024);
  const client=bytes(assertion.clientDataJSON,4096);
  const auth=bytes(assertion.authenticatorData,37,37); // no attestation/extension data accepted
  const signature=bytes(assertion.signature,80);
  const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(client));
  need(parsed&&parsed.type==='webauthn.get'&&parsed.challenge===expectedChallenge&&parsed.origin===pin.origin,
   'CLIENT_DATA');
  need((!Object.hasOwn(parsed,'crossOrigin')||parsed.crossOrigin===false)&&
   !Object.hasOwn(parsed,'topOrigin'),'CROSS_ORIGIN');
  need(timingSafeEqual(auth.subarray(0,32),sha256(pin.rpId)),'RP_ID');
  const flags=auth[32];
  // User presence and verification are both mandatory. Reject unknown flags,
  // attested credential data, and extension data. Backup-state consistency is
  // separate from signature validity; unique run-bound challenges prevent replay.
  need((flags&0x05)===0x05&&(flags&~0x1d)===0&&
   Boolean(flags&8)===pin.backupEligible&&(!(flags&16)||Boolean(flags&8)),'AUTHENTICATOR_FLAGS');
  return verifySignature('sha256',Buffer.concat([auth,sha256(client)]),parsePublicKey(pin.publicKeySpki),signature);
 }catch{return false;}
}
export function passkeyTransportBody(assertion){
 need(exactKeys(assertion,['credentialId','clientDataJSON','authenticatorData','signature']),'ASSERTION_FIELDS');
 return prefix+Buffer.from(JSON.stringify(assertion),'utf8').toString('base64url');
}
export function verifyPasskeyTransportComment(c,pin,comment,now){
 checkChallenge(c,now);
 validatePinnedOwnerCredential(pin);
 if(!comment||comment.user?.id!==ownerId||comment.user?.login!==ownerLogin||comment.user?.type!=='User'||
  comment.performed_via_github_app!=null||comment.author_association!=='OWNER'||
  !Number.isSafeInteger(comment.id)||comment.id<=0||
  comment.issue_url!==`https://api.github.com/repos/${repository}/issues/${c.issue}`||
  typeof comment.body!=='string'||!comment.body.startsWith(prefix)||comment.body.length>16000)return false;
 const created=Date.parse(comment.created_at||'');
 if(!Number.isFinite(created)||created<=c.issuedAt||created>now||comment.updated_at!==comment.created_at)return false;
 try{
  const assertion=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes(comment.body.slice(prefix.length),12000)));
  return verifyPackagePasskeyAssertion(c,pin,assertion,now);
 }catch{return false;}
}
export function selectPasskeyApproval(c,pin,comments,now){
 checkChallenge(c,now);validatePinnedOwnerCredential(pin);
 need(Array.isArray(comments),'PROVIDER_DATA');
 const matches=comments.filter(x=>verifyPasskeyTransportComment(c,pin,x,now));
 need(matches.length<=1,'DUPLICATE_DECISION');
 return matches[0]??null;
}
