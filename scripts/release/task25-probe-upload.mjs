// Shared, deterministic identity. No request supplies a storage path.
export async function task25ProbeFixture(runId) {
  if (typeof runId !== 'string' || !/^[1-9][0-9]{0,17}$/.test(runId)) throw Error('TASK25_PROBE_RUN_ID_INVALID');
  const hex = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode('freight-task25-probe-v1|' + runId))), b => b.toString(16).padStart(2, '0')).join('');
  const id = hex.slice(0,8)+'-'+hex.slice(8,12)+'-5'+hex.slice(13,16)+'-8'+hex.slice(17,20)+'-'+hex.slice(20,32);
  return {order:'QA-CI-'+runId+'-TASK25-PROBE', filename:'task25-storage-probe.txt', id,
    objectKey:'documents/'+id, uploadId:id, uploadKey:id+':0'};
}

export function bindTask25ProbeUpload(source) {
  function exact(before, after) {
    if (source.split(before).length !== 2) throw Error('TASK25_UNREVIEWED_PROBE_UPLOAD_LAYOUT');
    source=source.replace(before,()=>after);
  }
  // Acquire the broker's owner lock before resolving session/owner authorization
  // or any document write. A late request cannot re-create a closed fixture.
  const login='      const a = await db2.prepare("SELECT * FROM accounts WHERE login=? AND enabled=1 FOR UPDATE").bind(login).first();';
  exact(login, `      if (login === "rc20261110-owner") {
        await db2.prepare("SELECT pg_advisory_xact_lock(hashtextextended('qa-credential-broker:'||?,0))").bind(DATA_SCHEMA+":owner").first();
      }
`+login);
  const entry='      if (req2.headers.get("origin") !== new URL(req2.url).origin || !await isOwner())\n        return reply({ error: ';
  exact(entry, `      if (req2.headers.has("x-freight-task25-probe")) {
        await env.DB.prepare("SELECT pg_advisory_xact_lock(hashtextextended('qa-credential-broker:'||?,0))").bind(DATA_SCHEMA+":owner").first();
      }
`+entry);
  const db='      const db2 = env.DB;\n      await db2.prepare("INSERT OR IGNORE INTO order_access(order_code,access_token) VALUES(?,?)")';
  exact(db,`      const db2 = env.DB;
      const probeMatch = /^QA-CI-([1-9][0-9]{0,17})-TASK25-PROBE$/.exec(order);
      let task25Fixture;
      if (probeMatch || req2.headers.has("x-freight-task25-probe")) {
        if (!probeMatch || req2.headers.get("x-freight-task25-probe") !== probeMatch[1])
          return reply({error:"TASK25_PROBE_ORDER_REJECTED"},403);
        task25Fixture = await (${task25ProbeFixture.toString()})(probeMatch[1]);
        const live = await db2.prepare("SELECT actor FROM ci_credential_leases WHERE actor='owner' AND run_id=? AND attempt=1 AND NOT closed AND expires_at>clock_timestamp()").bind(probeMatch[1]).first();
        if (!live || files.length !== 1 || files[0].name !== task25Fixture.filename ||
            files[0].size !== new TextEncoder().encode("Synthetic QA Storage probe "+probeMatch[1]+"\\n").byteLength ||
            form.get("uploadId") !== task25Fixture.uploadId ||
            form.get("uploadKeys") !== JSON.stringify([task25Fixture.uploadKey]))
          return reply({error:"TASK25_PROBE_UPLOAD_REJECTED"},403);
      }
      await db2.prepare("INSERT OR IGNORE INTO order_access(order_code,access_token) VALUES(?,?)")`);
  const id='        const id = crypto.randomUUID(), key = "documents/" + id, name = f.name.replace(';
  exact(id, id.replace('crypto.randomUUID()', '(task25Fixture?.id ?? crypto.randomUUID())'));
  return source;
}
