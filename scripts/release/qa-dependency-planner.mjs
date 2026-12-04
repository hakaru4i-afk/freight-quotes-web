// Pure scheduling core. Does not authorize releases or trust external receipts.
// Callers must validate candidate identity and evidence before passing reusable successes.
export function planChecks(checks, { reusableSuccesses = [], maxParallel = 4 } = {}) {
  if (!Array.isArray(checks) || checks.length === 0) throw Error('QA_EMPTY_PLAN');
  if (!Number.isSafeInteger(maxParallel) || maxParallel < 1) throw Error('QA_INVALID_PARALLELISM');
  const graph = new Map();
  for (const check of checks) {
    if (!check || typeof check.id !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(check.id) || graph.has(check.id)) throw Error('QA_INVALID_OR_DUPLICATE_ID');
    if (!Array.isArray(check.needs) || !Array.isArray(check.resources)) throw Error('QA_EXPLICIT_DEPENDENCIES_AND_RESOURCES_REQUIRED:'+check.id);
    for (const values of [check.needs, check.resources]) {
      if (values.some(v=>typeof v !== 'string' || !v.trim()) || new Set(values).size !== values.length) throw Error('QA_INVALID_LIST:'+check.id);
    }
    graph.set(check.id, {id:check.id,needs:[...check.needs],resources:[...check.resources]});
  }
  for (const check of graph.values()) for (const dep of check.needs) {
    if (!graph.has(dep) || dep===check.id) throw Error('QA_UNKNOWN_OR_SELF_DEPENDENCY:'+check.id+':'+dep);
  }
  // Validate whole graph even when a previous run claims everything passed.
  const visiting=new Set(), visited=new Set();
  function visit(id) {
    if (visiting.has(id)) throw Error('QA_DEPENDENCY_CYCLE:'+id);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dep of graph.get(id).needs) visit(dep);
    visiting.delete(id); visited.add(id);
  }
  for (const id of graph.keys()) visit(id);
  if (!Array.isArray(reusableSuccesses) || new Set(reusableSuccesses).size!==reusableSuccesses.length || reusableSuccesses.some(id=>!graph.has(id))) throw Error('QA_INVALID_REUSABLE_CHECKS');
  const reusable=new Set(reusableSuccesses);
  // A dependent receipt cannot survive invalidation of a required fixture/ancestor.
  for (const id of visited) if (graph.get(id).needs.some(dep=>!reusable.has(dep))) reusable.delete(id);
  const completed=new Set(reusable);
  const waves=[];
  while (completed.size<graph.size) {
    const wave=[], resources=new Set();
    for (const check of graph.values()) {
      if (completed.has(check.id) || !check.needs.every(dep=>completed.has(dep))) continue;
      if (check.resources.some(resource=>resources.has(resource))) continue;
      wave.push(check.id);
      for (const resource of check.resources) resources.add(resource);
      if (wave.length===maxParallel) break;
    }
    if (!wave.length) throw Error('QA_UNSCHEDULABLE');
    waves.push(wave);
    for (const id of wave) completed.add(id);
  }
  return {reused:[...reusable],waves};
}

// Compute truthful runtime status: missing or blocked checks never count as success.
// This is a completeness report, not release authorization.
export function reportChecks(checks, outcomes) {
  planChecks(checks);
  const allowed=new Set(['success','failure','skipped','cancelled','blocked','invalidated','running','pending']);
  const ids=new Set(checks.map(c=>c.id));
  if (!outcomes || typeof outcomes !== 'object' || Array.isArray(outcomes)) throw Error('QA_INVALID_OUTCOMES');
  for (const [id,status] of Object.entries(outcomes)) if (!ids.has(id) || !allowed.has(status)) throw Error('QA_INVALID_OUTCOME:'+id);
  const byId=new Map(checks.map(c=>[c.id,c]));
  const resolved=new Map();
  function resolve(id) {
    if (resolved.has(id)) return resolved.get(id);
    const raw=Object.hasOwn(outcomes,id)?outcomes[id]:'missing';
    const dependencies=byId.get(id).needs.map(resolve);
    const blocked=dependencies.some(s=>['failure','skipped','cancelled','blocked','invalidated','missing'].includes(s));
    const waiting=dependencies.some(s=>s==='running'||s==='pending');
    const status=blocked && ['success','missing','skipped','pending','running'].includes(raw)?'blocked':waiting&&['success','missing','skipped','running'].includes(raw)?'pending':raw;
    resolved.set(id,status); return status;
  }
  const results=Object.fromEntries(checks.map(c=>[c.id,resolve(c.id)]));
  const counts=Object.fromEntries(['success','failure','skipped','cancelled','blocked','missing','invalidated','running','pending'].map(s=>[s,Object.values(results).filter(v=>v===s).length]));
  return {total:checks.length,counts,results,complete:counts.success===checks.length};
}
