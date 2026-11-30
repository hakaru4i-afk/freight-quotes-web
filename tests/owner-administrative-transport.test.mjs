import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const app=readFileSync(new URL("../app.js",import.meta.url),"utf8");
test("owner has carrier progress and VED date forms directly in execution cabinet",()=>{
  assert.ok(app.includes('["owner","carrier"].includes(c)&&Ue("applications.fill")&&'));
  assert.ok(app.includes('["owner","logistic"].includes(c)&&Ue("execution.customs")&&'));
  assert.ok(app.includes('action:M==="customs_wait"?"clearance":"warehouse"'));
});
