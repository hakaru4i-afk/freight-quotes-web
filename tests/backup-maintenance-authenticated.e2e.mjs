import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {readLock, stagingUrl, qaProject, qaFunction} from '../scripts/release/locked-release.mjs';

const project = 'ibclzdkxiozbzmniiygv', fn = 'freight-api-qa-rc20261110';
const site = 'https://hakaru4i-afk.github.io/freight-quotes-web/test/';
const origin = new URL(site).origin;
const api = 'https://' + project + '.supabase.co/functions/v1/' + fn;
const control = 'https://api.supabase.com/v1/projects/' + project + '/database/query/read-only';
const qaSchema = 'freight_qa_rc20261110';
export const leaseQuery = `WITH lease AS MATERIALIZED (
  SELECT pg_try_advisory_xact_lock(hashtextextended('freight:backup:maintenance:v1:freight_qa_rc20261110',0)) AS held
  WHERE to_regnamespace('freight_qa_rc20261110') IS NOT NULL AND current_setting('transaction_read_only') = 'on'
)
SELECT held, CASE WHEN held THEN pg_sleep(20)::text ELSE 'no-lock' END FROM lease`;

export function protectedContext(x = process.env) {
  assert.equal(x.GITHUB_ACTIONS, 'true');
  assert.equal(x.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(x.GITHUB_REPOSITORY, 'hakaru4i-afk/freight-quotes-web');
  assert.equal(x.GITHUB_REF, 'refs/heads/main');
  assert.equal(x.GITHUB_WORKFLOW_REF, x.GITHUB_REPOSITORY + '/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main');
  assert.equal(x.GITHUB_ACTOR, 'hakaru4i-afk');
  assert.equal(x.GITHUB_TRIGGERING_ACTOR, x.GITHUB_ACTOR);
  assert.equal(x.GITHUB_ACTOR_ID, '349383214');
  assert.match(x.GITHUB_RUN_ID ?? '', /^[1-9]\d*$/);
  assert.equal(stagingUrl, site);
  assert.equal(qaProject, project);
  assert.equal(qaFunction, fn);
}
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const get = (url, opts = {}) => fetch(url, {redirect:'error', cache:'no-store', signal: AbortSignal.timeout(9000), ...opts});

export async function sqlReadOnly(token, query, maxMs, fetcher = get) {
  const r = await fetcher(control, {
    method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({query}), signal:AbortSignal.timeout(maxMs)
  });
  assert.equal(r.status, 201, 'QA_READ_ONLY_CONTROL_HTTP_'+r.status);
  const rows = await r.json();
  assert.ok(Array.isArray(rows), 'QA_READ_ONLY_CONTROL_FORMAT');
  return rows;
}
async function status() {
  const r = await get(api+'/api/backup-maintenance?forceFunctionRegion=eu-central-1', {headers:{Origin:origin}});
  assert.equal(r.status, 200, 'QA_MAINTENANCE_STATUS_HTTP_'+r.status);
  const d = await r.json();
  assert.equal(d.protocol, 'freight-backup-admission-v1');
  assert.equal(typeof d.maintenance, 'boolean');
  return d.maintenance;
}
async function waitState(value, ms) {
  const end = Date.now()+ms;
  while (Date.now()<end) {
    if (await status()===value) return;
    await delay(350);
  }
  throw Error('QA_PAUSE_STATE_NOT_OBSERVED_'+value);
}

async function currentPair() {
  const r = await get(site+'active-runtime-pair.json');
  assert.equal(r.status,200,'QA_ACTIVE_PAIR_HTTP');
  return r.json();
}
async function main() {
  protectedContext();
  const managementToken = process.env.SUPABASE_ACCESS_TOKEN;
  delete process.env.SUPABASE_ACCESS_TOKEN; // Child browser must not inherit the existing service credential.
  assert.ok(managementToken, 'QA_READ_ONLY_CONTROL_UNAVAILABLE');
  const lock = readLock(), proof = await readJson(process.env.QA_BROWSER_BACKEND_PROOF_FILE);
  const pair = await currentPair();
  assert.deepEqual(pair, proof.activeRuntimePair);
  assert.equal(pair.environment,'staging');
  assert.equal(pair.productionAuthorized,false);
  assert.equal(pair.apiProject,project);
  assert.equal(pair.apiFunction,fn);
  assert.equal(pair.frontendSha,lock.frontendSha);
  assert.equal(pair.backendSha,lock.backendSha);
  const [cap] = await sqlReadOnly(managementToken, `SELECT current_setting('transaction_read_only')='on' AS read_only,
      to_regprocedure('${qaSchema}.purge_order_data_v1(text)') IS NOT NULL AS cleanup_exists,
      (SELECT count(*)=2 AND bool_and(a.login IN ('rc20261110-carriera','rc20261110-carrierb'))
       FROM ${qaSchema}.members m JOIN ${qaSchema}.accounts a ON a.login=m.email
       WHERE m.role='carrier' AND a.enabled=1) AS synthetic_carriers_only`, 9000);
  assert.ok(cap?.read_only===true&&cap?.cleanup_exists===true,'QA_ISOLATED_CLEANUP_UNVERIFIED');
  assert.equal(cap?.synthetic_carriers_only,true,'QA_NON_SYNTHETIC_RECIPIENTS_PRESENT');
  assert.equal(await status(),false,'QA_ALREADY_PAUSED');

  const {owner} = await readJson(process.env.QA_SESSIONS_FILE);
  assert.match(owner ?? '', /^[a-f0-9]{64}$/);
  const order = 'QA-MAINT-'+process.env.GITHUB_RUN_ID+'-'+randomUUID().slice(0,8).toUpperCase();
  const file = (label) => 'qa-maint-'+label+'-'+order.toLowerCase()+'.txt';
  const docs = '/api/documents?order='+encodeURIComponent(order);
  const requests = '/api/requests?order='+encodeURIComponent(order);
  const c = async (path, body) => {
    const url = new URL(api+path);
    url.searchParams.set('forceFunctionRegion','eu-central-1');
    const headers = {Origin:origin,Authorization:'Bearer '+owner};
    if (body && !(body instanceof FormData)) headers['Content-Type']='application/json';
    const r = await get(url, {method:body?'POST':'GET',headers,body:body instanceof FormData?body:body?JSON.stringify(body):undefined});
    return {status:r.status,body:await r.json(),requestId:r.headers.get('x-freight-request-id')};
  };
  const upload = (label) => {
    const body = new FormData();
    body.set('order',order);
    body.append('files',new Blob(['Synthetic isolated QA maintenance rehearsal.\n'],{type:'text/plain'}),file(label));
    return c('/api/documents',body);
  };
  const good = (r,label) => {
    assert.equal(r.status,200,label+'_HTTP_'+r.status);
    return r.body;
  };
  const ownerSession = good(await c('/api/session'),'QA_OWNER_SESSION');
  assert.ok(ownerSession.authenticated===true&&ownerSession.role==='owner','QA_OWNER_NOT_AUTHENTICATED');
  assert.equal(good(await c(docs),'QA_EMPTY_FIXTURE').files.length,0);
  const browser = await chromium.launch({headless:true});
  let fixtureAttempted = false;
  let leaseResult;
  try {
    const ctx = await browser.newContext({locale:'ru-RU',viewport:{width:1440,height:900},serviceWorkers:'block'});
    // Never let this synthetic identity be sent outside the tested portal and API.
    await ctx.route('**/*',route=>{
      const url = new URL(route.request().url());
      return ((url.origin===origin&&url.pathname.startsWith(new URL(site).pathname)) ||
        (url.origin===new URL(api).origin&&url.pathname.startsWith(new URL(api).pathname+'/')) ||
        ['data:','blob:'].includes(url.protocol)) ? route.continue() : route.abort();
    });
    await ctx.addInitScript(({token,site})=>{
      if (window===window.top&&location.href.startsWith(site))
        localStorage.setItem('freight-staging-ibclzdkxiozbzmniiygv-session-persistent-v1',token);
    },{token:owner,site});
    const page = await ctx.newPage();
    await page.goto(site,{waitUntil:'domcontentloaded'});
    await page.getByText(/^Выйти$/).first().waitFor({timeout:40000});
    const pane = page.locator('.cabinet-panel[data-section="create-request"]');
    await page.locator('.cabinet-sidebar nav a[href="#create-request"]').first().click();
    const field = pane.locator('input[aria-label="Номер заказа *"]');
    await field.fill(order);
    const dialog = page.locator('dialog#freight-backup-maintenance[open]');
    assert.equal(await dialog.count(),0,'QA_DIALOG_OPEN_BEFORE_PAUSE');

    fixtureAttempted = true;
    const baseline = await upload('before');
    assert.deepEqual(good(baseline,'QA_BASELINE_UPLOAD').saved,[file('before')]);
    // Create a tracked synthetic round so the existing staging-only cleanup can
    // remove both document metadata and objects. No real Bitrix ID is used.
    const created = good(await c('/api/requests',{
      order,summary:'Synthetic isolated QA maintenance fixture',
      deadline:'2099-12-15T12:00',bitrixTask:'',
      logistics:{sender_contact:'Synthetic QA',origin:'Brest, Belarus',destination:'Minsk, Belarus',
        cargo:'Synthetic QA',volume:'1',weight:'1',ready_date:'2099-12-01',
        incoterm:'EXW',incoterm_place:'Brest warehouse',dangerous_goods:'no'}
    }),'QA_TRACKED_FIXTURE');
    assert.equal(created.order,order);
    assert.equal(created.recipients,2,'QA_FIXTURE_RECIPIENT_COUNT');
    assert.match(created.round,/^[a-f0-9-]{36}$/);

    leaseResult = sqlReadOnly(managementToken,leaseQuery,27500).then(rows=>({rows}),error=>({error}));
    await Promise.race([
      waitState(true,9000),
      leaseResult.then(({error})=>{throw error??Error('QA_LEASE_RETURNED_BEFORE_PAUSE');})
    ]);
    const [blocked] = await Promise.all([
      upload('during'),
      dialog.waitFor({state:'visible',timeout:12000})
    ]);
    assert.equal(blocked.status,503,'QA_UPLOAD_NOT_BLOCKED_BY_SERVER');
    assert.equal(blocked.body.code,'BACKUP_MAINTENANCE');
    await page.keyboard.press('Escape');
    assert.equal(await dialog.count(),1,'QA_DIALOG_DISMISSIBLE');
    const lease = await leaseResult;
    if (lease.error) throw lease.error;
    assert.equal(lease.rows.length,1);
    assert.equal(lease.rows[0].held,true,'QA_LEASE_NOT_ACQUIRED');
    await waitState(false,12000);
    await dialog.waitFor({state:'hidden',timeout:18000});
    assert.equal(await field.inputValue(),order,'QA_DRAFT_LOST');
    const resumed = await upload('after');
    assert.deepEqual(good(resumed,'QA_RESUMED_UPLOAD').saved,[file('after')]);
    assert.deepEqual(good(await c(docs),'QA_UPLOAD_READBACK').files.map(row=>row.name).sort(),[file('after'),file('before')]);
    await ctx.close();
    console.log('QA_AUTH_MAINTENANCE_PHASES_PASS',{baseline:baseline.status,blocked:blocked.status,resumed:resumed.status,draftPreserved:true});
  } finally {
    try {
      if (leaseResult) await leaseResult;
      if (fixtureAttempted) {
        await waitState(false,18000);
        const data = good(await c(requests),'QA_CLEANUP_ROUND').request;
        const files = good(await c(docs),'QA_CLEANUP_DOCUMENTS').files;
        assert.ok(files.every(row=>[file('before'),file('during'),file('after')].includes(row.name)),'QA_CLEANUP_SCOPE_MISMATCH');
        if (data) {
          assert.equal(data.order_code,order,'QA_CLEANUP_SCOPE_MISMATCH');
          assert.match(data.round_id,/^[a-f0-9-]{36}$/);
          const purged = good(await c('/api/registry',{action:'delete',kind:'request',id:data.round_id,
            reason:'Remove current isolated GitHub QA fixture'}),'QA_FIXTURE_PURGE');
          assert.equal(purged.permanent,true);
          assert.equal(purged.orderDeleted,order);
          assert.ok(purged.storageObjects>=files.length,'QA_STORAGE_CLEANUP_UNVERIFIED');
          assert.deepEqual(good(await c(docs),'QA_CLEANUP_READBACK').files,[]);
        } else if (files.length) {
          for (const f of files)
            good(await c('/api/documents',{action:'remove',order,id:f.id}),'QA_DOCUMENT_HIDE');
          throw Error('QA_ORPHAN_FIXTURE_REQUIRES_SCOPED_STORAGE_CLEANUP:'+order);
        }
      }
    } finally { await browser.close(); }
  }
  assert.deepEqual(await currentPair(),pair,'QA_PAIR_CHANGED_DURING_TEST');
  console.log('QA_AUTH_MAINTENANCE_REHEARSAL_PASS; RELEASE_AUTHORIZED=false');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e=>{
  // Only print stack location or sanitized test marker; do not dump bodies, browser or token options.
  const reason=String(e.message).split('\n')[0].match(/^[A-Z][A-Z0-9_]+(?::QA-MAINT-[0-9]+-[A-F0-9]+)?$/)?.[0];
  console.error('QA_AUTH_MAINTENANCE_REHEARSAL_FAILED',reason??e.name);
  process.exitCode=1;
});
