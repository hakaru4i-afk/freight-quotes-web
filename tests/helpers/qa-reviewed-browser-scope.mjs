// Guard only reviewed concurrent browser groups. Ordinary mutation scenarios
// retain their original real transport. No synthetic HTTP success is returned.
import assert from 'node:assert/strict';
import {requireBusinessFixture,fixtureOrder,modeCheck,tenderCheck} from './isolated-qa-acceptance.mjs';
export const businessReadIds=Object.freeze(['MODE_MATRIX','TENDER_PDF']);
export function businessReadScope(report,identity){
 assert.equal(report.result,'PASS','QA_BUSINESS_FIXTURE_NOT_COMPLETE');
 const mode=requireBusinessFixture(report,modeCheck,identity);
 const tender=requireBusinessFixture(report,tenderCheck,identity);
 assert.deepEqual(mode.shipments.map(s=>s.tag).sort(),['AIR','MULTI','SEA']);
 const orders=mode.shipments.map(s=>{fixtureOrder(s.order,identity.runId,s.tag);return s.order;});
 fixtureOrder(tender.order,identity.runId,'TENDER');
 assert.equal(new Set([...orders,tender.order]).size,4,'QA_CONCURRENT_FIXTURE_COLLISION');
 return {modeOrders:orders,tenderOrder:tender.order};
}
export function reviewedGroupOperation(group,{method,path,body,modeOrders=[],dedicated=false}){
 assert.ok(['CABINET_READ','MODE_MATRIX','TENDER_PDF'].includes(group),'UNKNOWN_REVIEWED_BROWSER_GROUP');
 if(['GET','HEAD'].includes(method))return 'read';
 if(method==='POST'&&path==='/api/site-events')return 'suppress';
 if(method==='POST'&&path==='/api/route-distance'){
  if(group!=='MODE_MATRIX')return 'suppress';
  // This group alone may populate the isolated geocode cache; the concurrent
  // tender group cannot write to it. Do not send an arbitrary API operation.
  if(body?.action==='geocode_points'&&Array.isArray(body.addresses)&&body.addresses.length>0)return 'cache';
 }
 // The read-only tender browser does not need the map's automatic geocode.
 // Abort this exact background shape before transport; never respond with mock data.
 if(group==='TENDER_PDF'&&method==='POST'&&path==='/api/task2'&&
    body?.action==='geocode_route'&&Object.keys(body).sort().join(',')==='action,order'&&
    typeof body.order==='string'&&(dedicated?/^QA(?:-|_ONLY_)[A-Z0-9_-]{1,120}$/.test(body.order):body.order.length<=128&&body.order.trim().length>0))return 'suppress';
 if(group==='MODE_MATRIX'&&method==='POST'&&path==='/api/task2'&&body?.action==='geocode_route'&&modeOrders.includes(body.order))return 'scoped-geocode';
 return 'deny';
}
