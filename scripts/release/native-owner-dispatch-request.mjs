import {createHash} from 'node:crypto';

// Keep the same canonical field order as the isolated receiver. The GitHub
// transport's return_run_details flag is outside this authenticated request.
const fields=['base_sha','deadline','dispatch_key','feedback_id','record_id','register','source_key','task_description','task_title'];

export function nativeDispatchRequestDigest(body){
  const inputs=body?.inputs;
  if(body?.ref!=='main'||Object.keys(body).length!==2||!inputs||typeof inputs!=='object'||Array.isArray(inputs)||
    Object.keys(inputs).length!==fields.length||!fields.every(key=>Object.hasOwn(inputs,key)&&typeof inputs[key]==='string'))
    throw Error('NATIVE_OWNER_DISPATCH_REQUEST_INVALID');
  const canonical=Object.fromEntries(fields.map(key=>[key,inputs[key]]));
  return createHash('sha256').update(JSON.stringify({inputs:canonical,ref:'main'})).digest('hex');
}
