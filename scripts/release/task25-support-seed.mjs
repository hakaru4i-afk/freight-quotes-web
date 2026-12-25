// Build-time transformation for the pinned dedicated Task 2.5 package only.
const route = 'publicFingerprintSeed(name => Deno.env.get(name))';
const seedGate = "if(!ipSeed)return reply({error:'Канал временно недоступен. Повторите позже.'},503);";
const supportImport = "import {supportRequests} from './support-requests.ts';";
const routePrefix = '  if(new URL(req.url).pathname === "/api/support-requests") return await auditSpecial(() => ';
const existingRoute = routePrefix+'supportRequests(req,db,DATA_SCHEMA,DEPLOYMENT_ENV,'+route+'));';
const abort = () => { throw Error('TASK25_SUPPORT_SEED_SOURCE_LAYOUT_MISMATCH'); };
export function wireTask25SupportSeed(entry, handler) {
  if(entry.split(existingRoute).length!==2 || entry.split(supportImport).length!==2 ||
     handler.split(seedGate).length!==2 || handler.includes('await ipSeed()')) abort();
  // Preserve all existing validation and the rate limiter. Only a valid create
  // request asks for the seed, under the same dedicated DB transaction.
  return {
    entry:entry.replace(supportImport,(line)=>line+"\nimport {readTask25SupportSeed} from './task25-support-seed-reader.mjs';")
      .replace(existingRoute,()=> routePrefix+'supportRequests(req,db,DATA_SCHEMA,DEPLOYMENT_ENV,() => readTask25SupportSeed(db,DATA_SCHEMA,DEPLOYMENT_ENV,API_FUNCTION)));'),
    handler:handler.replace(seedGate,()=> 'ipSeed = await ipSeed();\n   '+seedGate)
  };
}

export function wireTask25PartnerSeed(entry,handler) {
  const call='return await partnerInquiryHandler(req,db,bucket,DEPLOYMENT_ENV,DATA_SCHEMA);';
  const signature='export async function partnerInquiryHandler(req,db,bucket,deploymentEnv,dataSchema){';
  const envImport='import {publicFingerprintSeed} from "./database-target.mjs";\n';
  const envLookup='const seed=publicFingerprintSeed(name => Deno.env.get(name));';
  if(entry.split(call).length!==2 ||
     !entry.includes("import {readTask25SupportSeed} from './task25-support-seed-reader.mjs';") ||
     handler.split(signature).length!==2 || handler.split(envImport).length!==2 ||
     handler.split(envLookup).length!==2 || handler.includes('await readSeed()'))
    throw Error('TASK25_PARTNER_SEED_SOURCE_LAYOUT_MISMATCH');
  return {
    entry:entry.replace(call,()=>call.slice(0,-2)+',() => readTask25SupportSeed(db,DATA_SCHEMA,DEPLOYMENT_ENV,API_FUNCTION));'),
    handler:handler.replace(signature,()=>signature.slice(0,-2)+',readSeed: () => Promise<string>){')
      .replace(envImport,()=> '')
      .replace(envLookup,()=> 'const seed=await readSeed();')
  };
}
