import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const app=readFileSync(new URL("../app.js",import.meta.url),"utf8");
test("owner has carrier progress and VED date forms directly in execution cabinet",()=>{
  assert.ok(app.includes('["owner","carrier"].includes(c)&&Ue("applications.fill")&&'));
  assert.ok(app.includes('["owner","logistic"].includes(c)&&Ue("execution.customs")&&'));
  assert.ok(app.includes('action:M==="customs_wait"?"clearance":"warehouse"'));
});

test("Owner supplier, design and tender actions are exposed with the right form inputs",()=>{
  assert.ok(app.includes('B=i==="supplier"||j&&c==="supplier",x=i==="designer"||j&&c==="content"'));
  assert.ok(app.includes('P==="design_result"?u.task.revision:u.order.revision'));
  assert.ok(app.includes('["owner","carrier"].includes(c)&&Ue("tenders.offer")'));
  assert.ok(app.includes('payload.participantId=ce.get("participantId")'));
  assert.ok(app.includes('payload.administrativeReason=ce.get("administrativeReason")'));
  assert.ok(app.includes('name:"administrativeReason",required:!0,minLength:10'));
});
