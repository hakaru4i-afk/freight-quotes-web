// Runtime code copied into the dedicated QA bundle only. No fallback to shared secrets.
export async function readTask25SupportSeed(db,schema,environment,api) {
  if (schema !== 'freight_qa_task25dec10' || environment !== 'staging' ||
      api !== 'freight-api-qa-task25dec10' || typeof db?.savepoint !== 'function') return '';
  try {
    const rows = await db.savepoint(tx => tx.unsafe(
      "SELECT seed FROM freight_qa_task25dec10.task25_support_fingerprint_seed WHERE singleton AND current_user = 'freight_qa_task25dec10_runner'"
    ));
    const seed=rows?.length===1 ? rows[0].seed : '';
    return typeof seed==='string' && /^[a-f0-9]{64}$/i.test(seed) ? seed : '';
  } catch {
    // The failed lookup rolls back to the savepoint; no secret/error is logged.
    return '';
  }
}
