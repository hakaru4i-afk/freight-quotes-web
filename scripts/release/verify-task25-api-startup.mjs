import {registerHooks} from 'node:module';
import {task25} from './locked-qa-task25.mjs';

// Load the emitted entry itself (including the pinned Backend startup
// validator), with a replaced driver that cannot make any connections.
// The harness is not a live health attestation and must not emit a receipt.
const target=process.argv[2];
if(!target?.startsWith('file:')||process.argv.length!==3)throw Error('TASK25_STARTUP_ENTRY_REQUIRED');
const mockDriver='data:text/javascript,'+encodeURIComponent(
  'export default function postgres(){return new Proxy(function(){throw Error("TASK25_STARTUP_DATABASE_FORBIDDEN")},{get(){return function(){throw Error("TASK25_STARTUP_DATABASE_FORBIDDEN")}}})}'
);
registerHooks({resolve(specifier,context,resolveNext){
  if(specifier===target||['node:crypto','node:buffer','node:zlib'].includes(specifier))
    return resolveNext(specifier,context);
  if(specifier==='npm:postgres@3.4.9')return {url:mockDriver,shortCircuit:true};
  throw Error('TASK25_STARTUP_UNREVIEWED_DEPENDENCY');
}});
const env=Object.freeze({
 SUPABASE_URL:'https://'+task25.project+'.supabase.co',
 SUPABASE_DB_URL:'postgresql://postgres:synthetic@db.'+task25.project+'.supabase.co:5432/postgres',
 SB_REGION:task25.region,
});
let serveCount=0;
globalThis.fetch=()=>{throw Error('TASK25_STARTUP_NETWORK_FORBIDDEN');};
globalThis.Deno=Object.freeze({
 env:Object.freeze({get:key=>Object.hasOwn(env,key)?env[key]:undefined}),
 serve:handler=>{if(typeof handler!=='function')throw Error('TASK25_STARTUP_HANDLER_INVALID');serveCount++;},
});
await import(target);
if(serveCount!==1)throw Error('TASK25_STARTUP_HANDLER_MISSING');
console.log('TASK25_ENTRY_STARTUP_OK_NO_NETWORK');
