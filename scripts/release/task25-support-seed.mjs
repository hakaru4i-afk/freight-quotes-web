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
