// Packaged as index.ts together with the exact reviewed core and generated,
// non-secret per-run configuration. No Supabase gateway JWT assumption.
import {createRemoteJWKSet,jwtVerify} from 'npm:jose@6.1.0';
import {makeEdgeHandler,ISSUER} from './core.mjs';
import {config} from './config.mjs';
const jwks=createRemoteJWKSet(new URL(ISSUER+'/.well-known/jwks'),{timeoutDuration:5000,cooldownDuration:30000});
Deno.serve(makeEdgeHandler({
  config,
  verifyJwt:(token,options)=>jwtVerify(token,jwks,options),
  readEnv:name=>Deno.env.get(name)
}));
