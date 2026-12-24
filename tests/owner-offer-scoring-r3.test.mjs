import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {scoreOffers as scoreRaw,OFFER_SCORE_WEIGHTS,OFFER_SCORE_BANDS} from '../offer-scoring.mjs';

const make=(id,extra={})=>({
 id,order_code:'WS26122',round_id:'r1',decision:'accepted',submitted_email:id,
 amount:5000,days:30,currency:'USD',weight:'1300',mode:'ЖД',
 departure_station:'Ningbo',origin:'Yuyao',destination:'Минск',
 route:'Хоргос - Достык - Минск',waypoints:'Погранпереход CN Хоргос; Достык',
 insurance:'included',extras:'none',...extra
});
const at='2026-11-17T14:00:00Z';
// Fixture models the verified server evidence, not a client assertion.
const scoreOffers=(bids,policies,asof,base={})=>scoreRaw(bids,policies,asof,Object.fromEntries(bids.map(b=>[b.id,{...(b.waypoints==='Погранпереход CN Хоргос; Достык'?{borderEvidence:{version:1,confirmed:true,bidId:b.id,roundId:b.round_id,orderCode:b.order_code,waypoints:b.waypoints,route:String(b.route||'')}}:{}),...base[b.id]}])));

test('Seven criteria sum to 100 with agreed bands',()=>{
 assert.deepEqual(Object.values(OFFER_SCORE_WEIGHTS),[25,20,10,15,15,10,5]);
 assert.equal(Object.values(OFFER_SCORE_WEIGHTS).reduce((a,b)=>a+b),100);
 assert.deepEqual(OFFER_SCORE_BANDS.map(x=>x.min),[90,80,70,60,35,0]);
});
test('Different currencies, rounds, transport and weights are never ranked together',()=>{
 for(const extra of [{currency:'CNY'},{round_id:'r2'},{mode:'Авто'},{weight:'1600'}]){
  const result=scoreOffers([make('A'),make('B',extra)],{},at);
  for(const s of Object.values(result)){
   assert.equal(s.comparable,false);
   assert.equal(s.uniqueBest,false);
   assert.equal(s.score,Object.values(s.breakdown).reduce((a,b)=>a+b,0));
   assert.equal(s.provisional,true);
   assert.equal(s.tags.length,0);
  }
 }
});
test('Missing extras keep the mathematical score and do not invent a winner',()=>{
 const result=scoreOffers([make('A',{extras:''}),make('B',{amount:6000})],{},at);
 assert.equal(result.A.score,90);
 assert.equal(result.B.score,96);
 assert.equal(result.A.uniqueBest,false);
 assert.equal(result.B.uniqueBest,false);
 assert.equal(result.A.category,'Предварительная оценка');
 assert.match(result.A.statusExplanation,/Доплаты по этой ставке не подтверждены/);
 assert.ok(!result.A.tags.some(x=>/доплат/i.test(x)));
 assert.ok(!result.A.notes.some(x=>/доплат|Дополнительные расходы/i.test(x)));
});
test('Blocked, late unapproved, and expired bids are excluded',()=>{
 const bids=[
  make('A',{decision:'pending'}),make('B',{valid_until:'2026-11-16'}),
  make('C'),make('D',{decision:'accepted'})];
 const r=scoreOffers(bids,{D:{blocked:true}},at);
 for(const id of ['A','B','D']){assert.equal(r[id].eligible,false);assert.equal(r[id].score,null);}
 assert.equal(r.C.eligible,true);
});
test('Specific station, route, border, and conditions leaders require proof',()=>{
 const result=scoreOffers([
  make('A',{route:'',waypoints:'',departure_station:'',insurance:'',amount:4500,days:35}),
  make('B',{amount:5000,days:25})
 ],{},at);
 assert.ok(result.B.tags.some(x=>/станц/i.test(x)));
 assert.ok(result.B.tags.some(x=>/маршрут/i.test(x)));
 assert.ok(result.B.tags.some(x=>/погран/i.test(x)));
 assert.ok(result.B.tags.some(x=>/быстра/i.test(x)));
 assert.ok(result.A.notes.some(x=>/маршрут/i.test(x)));
});
test('No automatic winner and no duplicate best offer on a tie',()=>{
 const r=scoreOffers([make('A'),make('B')],{},at);
 assert.equal(r.A.isBalancedLeader,false);
 assert.equal(r.B.isBalancedLeader,false);
 assert.equal(r.A.uniqueBest,false);
 assert.equal(r.B.uniqueBest,false);
 assert.ok(r.A.tieForBest&&r.B.tieForBest);
 assert.ok(!('winner' in r.A));
});
test('Production and test use the integrated Owner React offer cards, no duplicate comparison table',()=>{
  // Staging and production may intentionally run different approved versions.
  // They must both retain the seven-criteria scorer, but not share unreviewed files.
  for(const path of ['../offer-scoring.mjs','../test/offer-scoring.mjs'])
    assert.match(readFileSync(new URL(path,import.meta.url),'utf8'),/export function scoreOffers\(/);
  const a=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const b=readFileSync(new URL('../test/index.html',import.meta.url),'utf8');
  const prod=JSON.parse(readFileSync(new URL('../build-info.json',import.meta.url),'utf8'));
  const staging=JSON.parse(readFileSync(new URL('../test/build-info.json',import.meta.url),'utf8'));
  // Cache keys follow their independently attested environments; a rotated
  // release build ID must not be mistaken for a regression in the score UI.
  const model=JSON.parse(readFileSync(new URL('../business-process-model.json',import.meta.url),'utf8'));
  const narrow=model.fqR01Candidate?.baseFrontendCommit==='e39e3a0a710bee04a649e06932148426f3cc2a6a' &&
    model.fqR01Candidate?.backendSourceCommit==='fcde6f8915a788dc0548bcd013c6d0b120ec5b62';
  if(narrow && !a.includes("./app.js?v=2201fe3e618f")){
    // SH88-based source candidate: root app bytes are preserved and the
    // entrypoint is stamped with their Git blob prefix, not live build-info.
    const bytes=readFileSync(new URL('../app.js',import.meta.url));
    const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
    assert.equal(blob,'a3a2cb6315aca0215933529ed505d6d454ee9121','SH88 root app bytes preserved');
    assert.deepEqual([...a.matchAll(/\.\/app\.js\?v=([a-f0-9]+)(?=["'])/g)].map(m=>m[1]),[blob.slice(0,12)],'Production candidate cache key matches exact root app bytes');
  }else if(!a.includes('./app.js?v='+prod.build)){
    // Reviewed startup source candidate: root metadata still records the
    // historical published build. The source cache must match exact bytes;
    // the protected packager will replace both build identities on release.
    const bytes=readFileSync(new URL('../app.js',import.meta.url));
    const content=bytes.toString('utf8');
    const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
    assert.match(content,/async function fqStartupRead\(/);
    assert.deepEqual([...a.matchAll(/\.\/app\.js\?v=([a-f0-9]+)(?=["'])/g)].map(m=>m[1]),[blob.slice(0,12)]);
    const markers=[...content.matchAll(/currentVersion:"([a-f0-9]{20})"/g)];
    assert.equal(markers.length,1);
    assert.equal(markers[0][1],createHash('sha256').update(content.replace(/currentVersion:"[a-f0-9]{20}"/g,'currentVersion:"BUILD_ID"')).digest('hex').slice(0,20));
  }else{
    assert.ok(a.includes('./app.js?v='+prod.build),'Production app cache key is the recorded active build');
  }
  assert.ok(b.includes('./app.js?v='+staging.servedAppBlobSha.slice(0,12)),'Staging app cache key matches its candidate source');
  for(const html of [a,b]){
    assert.doesNotMatch(html,/owner-offer-evaluation-20261117\.mjs\?v=/);
    assert.doesNotMatch(html,/owner-offer-evaluation-20261117\.css\?v=/);
  }
  const scripts=['../app.js','../test/app.js'].map(f=>readFileSync(new URL(f,import.meta.url),'utf8'));
  for(const src of scripts){
    assert.match(src,/analysis:g\.analysis\|\|\{\}/);
    assert.doesNotMatch(src,/scoreOffersR2\(/);
    assert.match(src,/КРИТЕРИИ СОПОСТАВЛЕНИЯ · 100 БАЛЛОВ/);
    assert.match(src,/Открыть расшифровку 7 критериев/);
    assert.match(src,/Равные оценки не означают двух победителей/);
  }
});

test('80 and 90 points remain exact, with a single surcharge warning',()=>{
 const offers=[make('A',{extras:'',amount:5000}),make('B',{extras:'',amount:8000})];
 const r=scoreOffers(offers,{},at);
 assert.equal(r.A.score,90);assert.equal(r.B.score,81);
 const q=scoreOffers([make('A',{extras:''}),make('B',{extras:'',amount:8500})],{},at);
 assert.equal(q.B.score,80);
 for(const a of [...Object.values(r),...Object.values(q)]){
  assert.equal(a.score,Object.values(a.breakdown).reduce((n,v)=>n+v,0));
  assert.equal(a.provisional,true);assert.equal(a.uniqueBest,false);
  assert.equal([a.category,a.statusExplanation,a.priceBasis,...a.tags,...a.notes].filter(x=>/доплат/i.test(x)).length,1);
 }
 assert.ok(r.A.tags.includes('Самая низкая заявленная цена'));
 const tie=scoreOffers([make('A',{extras:''}),make('B',{extras:''})],{},at);
 assert.ok(tie.A.tags.includes('Равная предварительная оценка'));
 assert.equal(tie.A.isBalancedLeader,false);
});

test('Unconfirmed and stale border evidence cannot earn full points',()=>{const bid={id:'raw',order_code:'TEST',round_id:'r1',decision:'accepted',amount:5000,days:30,mode:'ЖД',weight:'1300',currency:'USD',route:'НЕ через Хоргос',waypoints:'Хоргос'};const t='2026-11-17T12:00:00Z';assert.equal(scoreRaw([bid],{},t).raw.breakdown.border,7);assert.equal(scoreRaw([{...bid,waypoints:''}],{},t).raw.breakdown.border,0);assert.equal(scoreRaw([bid],{},t,{raw:{borderEvidence:{version:1,confirmed:true,bidId:'other',roundId:'r1',orderCode:'TEST',waypoints:'Хоргос'}}}).raw.breakdown.border,7);});
