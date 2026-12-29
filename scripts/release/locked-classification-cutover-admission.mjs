// Ordinary release is not a continuous classification cutover orchestrator.
// This gate has no approval/receipt override. Replace it only when the protected
// transition implements continuous resource-side fencing or verified ACK replay.
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

const transitionBackend='f6988c26bd4440d67fad281379c1426783cea611';
const transitionMarker='task-classification-storage-version';
const block='CLASSIFICATION_CONTINUOUS_CUTOVER_NOT_IMPLEMENTED';
export const classificationHandler='src/transport-application/owner-register-execution.ts';

export function assertSupportedClassificationHandler(handler){
  if(handler.includes(transitionMarker)) throw Error(block);
}

export function assertOrdinaryProductionCutover(lock,source){
  if (!/^[a-f0-9]{40}$/.test(lock?.backendSha||'')) throw Error('INVALID_BACKEND_RELEASE_LOCK');
  // The locked transition candidate is known before any backup/provider effect.
  if (lock.backendSha===transitionBackend) throw Error(block);
  // Defence in depth for later candidates carrying the same storage protocol.
  // Existing legacy candidates without this marker retain their old behaviour.
  if (source!==undefined) {
    const handler=join(source,classificationHandler);
    if (existsSync(handler)) assertSupportedClassificationHandler(readFileSync(handler,'utf8'));
  }
}
