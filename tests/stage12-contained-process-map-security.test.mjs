import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
function maps(dir) {
 return readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
  const p=join(dir,e.name); return e.isDirectory()?maps(p):e.name==='process-map.html'?[p]:[];
 });
}
test('all current and archived cabinet maps reject nonliteral destinations',()=>{
 const paths=['process-map.html','test/process-map.html',...maps('process-history'),...maps('test/process-history')];
 assert.ok(paths.length>=25);
 for(const path of paths){
  const html=readFileSync(path,'utf8');
  const lower=html.toLowerCase(),open='<script>',close='</script>';
  const start=lower.indexOf(open),end=lower.indexOf(close,start+open.length);
  assert.ok(start>=0&&end>start,path);
  assert.equal(lower.indexOf(open,start+open.length),-1,path);
  const links=[];let handler;
  const root={replaceChildren(){links.length=0},append(a){links.push(a)}};
  const document={getElementById(id){return id==='role'?{addEventListener(_,fn){handler=fn}}:root},querySelectorAll(){return []},createElement(){return {}}};
  runInNewContext(html.slice(start+open.length,end),{document},{timeout:1000});
  const roles=[...html.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]);
  assert.ok(roles.includes('all')&&roles.includes('owner'),path);
  for(const role of roles){
   handler.call({value:role});
   if(role==='all')assert.equal(links.length,0,path);
   else {assert.equal(links.length,1,path);assert.equal(links[0].href,'processes/cabinet-'+role+'.svg',path)}
  }
  for(const invalid of ['../../outside','owner?x=1','<script>','javascript:alert(1)','__proto__','OWNER','',null]){
   handler.call({value:invalid});assert.equal(links.length,0,path);
  }
 }
 assert.doesNotMatch(readFileSync('scripts/build-process-maps.mjs','utf8'),/a\.href='processes\/cabinet-'\s*\+\s*this\.value/);
});
