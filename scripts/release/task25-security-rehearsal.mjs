import {pathToFileURL} from 'node:url';

const schema='freight_qa_task25dec10';
const labels=[
 ['5e867eff-1737-4412-963b-0af780945ea7','QA_ONLY_SG_EXCLUSIVEA_1795867609155','closed',[['rc20261110-carriera','Synthetic QA A']]],
 ['3a2e0765-6819-439a-a438-612d70dc1fac','QA_ONLY_SG_EXCLUSIVEB_1795867609155','closed',[['rc20261110-carrierb','Synthetic QA B']]],
 ['530fc879-54b5-45af-8d39-0db6adaf0e34','QA-CI-47653660075-TENDER-B1DF3A89','finalized',
  [['rc20261110-carriera','Synthetic QA A'],['rc20261110-carrierb','Synthetic QA B']]]
];
const uid=n=>'00000000-2500-4000-8000-'+String(n).padStart(12,'0');
const at='2020-01-01T00:00:00.000Z', end='2020-01-01T00:30:00.000Z', actor='rc20261110-owner';
const archiveSource=uid(250);
const q=v=>v===null?'NULL':typeof v==='number'?String(v):"'"+String(v).replaceAll("'","''")+"'";
const list=v=>v.map(q).join(',');
const insert=(table,rows)=>{
 const names=Object.keys(rows[0]);
 return 'INSERT INTO "'+schema+'".'+table+' ('+names.join(',')+') VALUES\n'+
  rows.map(row=>'('+list(names.map(key=>row[key]))+')').join(',\n')+';';
};

export function securityFixtureRows(){
 const tenders=[],participants=[],offers=[],events=[],logistics=[];
 for(const [i,[id,order,status,actors]] of labels.entries()){
  const tender={id,protocol:'QA-TASK25-FIXTURE-'+(i+1),order_code:order,bitrix_task:'',
   title:'Synthetic QA tender '+(i+1),criteria:'Synthetic privacy fixture',mode:'price',currency:'USD',step:15,
   ceiling:null,deadline:end,original_deadline:end,extension:0,status,created:at,created_by:actor,
   winner:status==='finalized'?uid(5):null,reason:'Synthetic QA archive',finalized:status==='finalized'?end:null,snapshot:null};
  const ps=actors.map(([login,name],j)=>({id:uid(i*2+j+1),tender_id:id,login,name}));
  const ls={round_id:id,origin:'Synthetic QA origin',destination:'Synthetic QA destination',cargo:'Synthetic QA cargo'};
  const os=status==='finalized'?[[0,1000,'initial'],[1,990,'initial'],[0,950,'bid']].map(([j,amount,kind],k)=>({
   id:uid(20+k),tender_id:id,seq:k+1,participant_id:ps[j].id,amount,days:21,
   terms:JSON.stringify({note:'Synthetic QA private terms '+(j+1)}),created:at,kind,request_id:uid(30+k)
  })):[];
  const specs=status==='finalized'?[['created',{source_round_id:archiveSource,order,currency:'USD'}],
   ['initial',{participant_id:ps[0].id,offer_id:os[0].id,amount:os[0].amount}],
   ['initial',{participant_id:ps[1].id,offer_id:os[1].id,amount:os[1].amount}],
   ['offer',{participant_id:ps[0].id,offer_id:os[2].id,amount:os[2].amount}],
   ['extended',{deadline:end}],['closed_early',{reason:'Synthetic QA archive'}],
   ['finalized',{winner:tender.winner,offer_id:os[2].id,source_round_id:archiveSource,currency:'USD',amount:950}]]:
   [['created',{order}],['closed',{reason:'Synthetic QA fixture'}]];
  const es=specs.map(([type,detail],k)=>({id:uid(100+i*10+k),tender_id:id,seq:k+1,actor,type,
   created:type==='created'?at:end,detail:JSON.stringify(detail)}));
  if(status==='finalized')tender.snapshot=JSON.stringify({tender:{...tender},logistics:ls,participants:ps,
   offers:os.map(o=>({...o,decision:'accepted',currently_eligible:1})),events:es.map(e=>({...e,detail:JSON.parse(e.detail)}))});
  tenders.push(tender);participants.push(...ps);offers.push(...os);events.push(...es);logistics.push(ls);
 }
 return {tenders,tender_participants:participants,tender_offers:offers,tender_events:events,request_logistics:logistics};
}

export function securityFixtureRehearsal() {
 const rows=securityFixtureRows(), ids=list(labels.map(x=>x[0])), codes=list(labels.map(x=>x[1]));
 const guard=String.raw`
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='12s';
SET LOCAL ROLE freight_qa_task25dec10_runner;
SET LOCAL search_path=pg_catalog;
DO $guard$
BEGIN
 IF current_user <> 'freight_qa_task25dec10_runner' THEN RAISE EXCEPTION 'TASK25_WRONG_ROLE'; END IF;
END
$guard$;
LOCK TABLE "freight_qa_task25dec10".tenders, "freight_qa_task25dec10".tender_participants,
 "freight_qa_task25dec10".tender_offers, "freight_qa_task25dec10".tender_events,
 "freight_qa_task25dec10".request_logistics, "freight_qa_task25dec10".sessions,
 "freight_qa_task25dec10".ci_credential_leases IN SHARE ROW EXCLUSIVE MODE;`;
 const checks=`DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM "${schema}".sessions)
  OR EXISTS(SELECT 1 FROM "${schema}".ci_credential_leases WHERE NOT closed AND expires_at>clock_timestamp()) THEN
   RAISE EXCEPTION 'TASK25_FIXTURE_CONTOUR_BUSY';
 END IF;
 IF EXISTS(SELECT 1 FROM "${schema}".tenders WHERE id IN (${ids}) OR order_code IN (${codes})
  OR protocol IN ('QA-TASK25-FIXTURE-1','QA-TASK25-FIXTURE-2','QA-TASK25-FIXTURE-3'))
  OR EXISTS(SELECT 1 FROM "${schema}".request_logistics WHERE round_id IN (${ids})) THEN
   RAISE EXCEPTION 'TASK25_FIXTURE_COLLISION';
 END IF;
 IF (SELECT count(*) FROM "${schema}".accounts WHERE enabled=1
   AND login IN ('rc20261110-owner','rc20261110-carriera','rc20261110-carrierb'))<>3 THEN
   RAISE EXCEPTION 'TASK25_FIXTURE_ACTORS_NOT_READY';
 END IF;
END
$guard$;`;
 const result=`DO $proof$
BEGIN
 IF (SELECT count(*) FROM "${schema}".tenders WHERE id IN (${ids}))<>3
 OR (SELECT count(*) FROM "${schema}".tender_participants WHERE tender_id IN (${ids}))<>4
 OR (SELECT count(*) FROM "${schema}".tender_offers WHERE tender_id IN (${ids}))<>3
 OR (SELECT count(*) FROM "${schema}".tender_events WHERE tender_id IN (${ids}))<>11
 OR (SELECT count(*) FROM "${schema}".request_logistics WHERE round_id IN (${ids}))<>3
 OR NOT EXISTS(SELECT 1 FROM "${schema}".tenders WHERE id='${labels[2][0]}' AND status='finalized'
     AND snapshot::jsonb#>>'{tender,winner}'=winner
     AND jsonb_array_length(snapshot::jsonb->'participants')=2
     AND jsonb_array_length(snapshot::jsonb->'offers')=3
     AND jsonb_array_length(snapshot::jsonb->'events')=7) THEN
   RAISE EXCEPTION 'TASK25_FIXTURE_REHEARSAL_ROWS_MISMATCH';
 END IF;
END
$proof$;
SELECT 3 AS tenders,4 AS participants,3 AS offers,11 AS events,3 AS logistics;
ROLLBACK;`;
 return [guard,checks,...Object.entries(rows).map(([t,v])=>insert(t,v)),result].join('\n')+'\n';
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
 if(process.argv.length!==2)throw Error('Only rollback-only SQL generation is supported');
 process.stdout.write(securityFixtureRehearsal());
}
