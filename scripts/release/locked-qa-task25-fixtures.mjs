import {requireCheck} from './locked-release.mjs';
import {matchesTask25Pair,task25} from './locked-qa-task25.mjs';

// The SECURITY gate reads these retained synthetic cases by exact ID. Schema
// compatibility alone does not prove that the data is present.
const query=`
WITH expected(id, order_code, status, participants) AS (VALUES
 ('5e867eff-1737-4412-963b-0af780945ea7','QA_ONLY_SG_EXCLUSIVEA_1795867609155','closed',ARRAY['rc20261110-carriera']),
 ('3a2e0765-6819-439a-a438-612d70dc1fac','QA_ONLY_SG_EXCLUSIVEB_1795867609155','closed',ARRAY['rc20261110-carrierb']),
 ('530fc879-54b5-45af-8d39-0db6adaf0e34','QA-CI-47653660075-TENDER-B1DF3A89','finalized',ARRAY['rc20261110-carriera','rc20261110-carrierb'])
)
SELECT count(*)::int AS matching FROM expected e
JOIN "freight_qa_task25dec10".tenders t
  ON t.id::text=e.id AND t.order_code=e.order_code AND t.status=e.status
WHERE e.participants = (SELECT array_agg(p.login ORDER BY p.login)
                        FROM "freight_qa_task25dec10".tender_participants p WHERE p.tender_id=t.id)`;

export async function verifyTask25SecurityFixtures(lock,token,fetcher=fetch){
 requireCheck(matchesTask25Pair(lock)&&token,'TASK25_SECURITY_FIXTURE_CONTEXT_REQUIRED');
 const response=await fetcher('https://api.supabase.com/v1/projects/'+task25.project+'/database/query/read-only',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({query}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)
 });
 requireCheck(response.ok,'TASK25_SECURITY_FIXTURE_READBACK_HTTP_'+response.status);
 const rows=await response.json();
 requireCheck(Array.isArray(rows)&&rows.length===1&&Number.isInteger(rows[0]?.matching)&&rows[0].matching>=0&&rows[0].matching<=3,
  'TASK25_SECURITY_FIXTURE_READBACK_INVALID');
 requireCheck(rows[0].matching===3,'TASK25_SECURITY_FIXTURES_MISSING:'+rows[0].matching+'/3');
}
