import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
for (const path of ['app.js','test/app.js']) {
 test(path+' loads the Owner cabinet list only after an explicit click and role check',async()=>{
  const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const start=source.indexOf('function X0(){'), end=source.indexOf('let _=[...i.presets',start);
  assert.ok(start>=0&&end>start,'the preview component still has its initial view');
  const initialView=source.slice(start,end)+'}';
  for(const [role,allowed] of [['carrier',false],['designer',false],['owner',true]]){
   const calls=[];
   const jsx=(type,props)=>({type,props});
   const preview=runInNewContext('('+initialView+')',{
    yo:{useState:value=>[value,()=>{}],useRef:current=>({current}),useEffect:effect=>effect()},
    window:{},sessionStorage:{getItem:()=>null},ke:text=>text,o:jsx,r:jsx,
    async fetch(url){
     calls.push(url);
     if(url==='/api/session?owner-check=1')return {ok:true,json:async()=>({role})};
     assert.equal(url,'/api/test-cabinets');
     return {ok:true,json:async()=>({presets:[],users:[]})};
    },
   });
   const button=preview().props.children[0];
   assert.equal(button.type,'button');
   assert.deepEqual(calls,[],'mount must not request the role or cabinet list');
   await button.props.onClick();
   assert.deepEqual(calls,allowed?['/api/session?owner-check=1','/api/test-cabinets']:['/api/session?owner-check=1']);
  }
  assert.ok(source.includes('!i.startsWith("/api/session?owner-check=1")&&h.set("x-freight-preview-login",d)'),'actual role check cannot accidentally inherit owner preview header');
  assert.doesNotMatch(source,/"\/api\/site-events"/);
  assert.ok(source.includes('fr["site-monitor"]="monitor.read"'),'the foreground site monitor keeps its access guard');
 });
}
