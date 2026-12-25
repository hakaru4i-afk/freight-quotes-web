import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { spawnSync } from 'node:child_process';

function maps(dir) {
 return readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
  const p=join(dir,e.name); return e.isDirectory()?maps(p):e.name==='process-map.html'?[p]:[];
 });
}
test('all public process maps only link to literal cabinet destinations',()=>{
 const paths=['process-map.html','test/process-map.html',...maps('process-history'),...maps('test/process-history')];
 assert.ok(paths.length>=28);
 for(const path of paths){
  const html=readFileSync(path,'utf8');
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,1,path);
  const links=[];let handler;
  const root={replaceChildren(){links.length=0;},append(a){links.push(a);}};
  const document={getElementById(id){return id==='role'?{addEventListener(_,fn){handler=fn;}}:root;},
   querySelectorAll(){return [];},createElement(){return {};}};
  runInNewContext(scripts[0][1],{document},{timeout:1000});
  const roles=[...html.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]);
  assert.ok(roles.includes('all')&&roles.includes('owner'));
  for(const role of roles) {
   handler.call({value:role});
   if(role==='all')assert.equal(links.length,0,path);
   else assert.equal(links[0]?.href,'processes/cabinet-'+role+'.svg',path);
  }
  for(const invalid of ['../../outside','owner?x=1','<script>','javascript:alert(1)']){
   handler.call({value:invalid});assert.equal(links.length,0,path);
  }
 }
});
test('historical handoff rejects arbitrary provenance or ZIP entries; no artifact content executed',()=>{
 const p=spawnSync('python3',['tests/test-sh59-handoff-security.py'],{encoding:'utf8'});
 assert.equal(p.status,0,p.stderr||p.error?.message);
});
test('legacy prepare is read-only and publishes pinned Git source, not artifact extraction',()=>{
 const s=readFileSync('.github/workflows/sh59-staging-only-pages.yml','utf8');
 const prepare=s.split('  prepare:')[1].split('  deploy:')[0];
 assert.match(prepare,/pages: read/);
 assert.doesNotMatch(prepare,/pages: write|gh run download|tar -x/);
 assert.match(prepare,/ref: 6e0a465b2b031558989f62b38dc7939797434686/);
 assert.match(prepare,/trusted-sh59-source\/test/);
 assert.match(prepare,/verify-sh59-handoff\.py/);
 assert.match(prepare,/github\.ref_protected/);
});
