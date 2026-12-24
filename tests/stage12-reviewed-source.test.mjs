import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isStage12ReviewedSource,reviewedSource,removeExactLine} from './helpers/stage12-reviewed-source.mjs';
test('legacy root cannot activate the reviewed candidate condition',()=>assert.equal(isStage12ReviewedSource(()=>Buffer.from('historical root')),false));
test('reviewed source requires every exact candidate and historical file, with no ability to accept an altered non-app file',()=>{
 assert.equal(isStage12ReviewedSource(),true,'Exact candidate fixture required');
 for(const path of Object.keys(reviewedSource).filter(p=>p!=='app.js')){
  assert.throws(()=>isStage12ReviewedSource(p=>p===path?Buffer.from('altered bytes'):readFileSync(p)),/UNREVIEWED_STAGE12_SOURCE/);
 }
});
test('reviewed delta can remove only one exact line',()=>{
 assert.equal(removeExactLine('a\nb\nc\n','b\n'),'a\nc\n');
 assert.throws(()=>removeExactLine('a\n','b\n'),/REVIEWED_REMOVAL_NOT_UNIQUE/);
 assert.throws(()=>removeExactLine('b\nb\n','b\n'),/REVIEWED_REMOVAL_NOT_UNIQUE/);
});

test('root and staging pass denial through actual React wrapper and gate owner preview',()=>{
 for(const path of ['app.js','test/app.js']){
  const src=readFileSync(path,'utf8');
  const start=src.indexOf('function Dy({children:i})'),end=src.indexOf('function bf()',start);
  assert.ok(start>=0&&end>start);
  const real=src.slice(start,end);
  const child={props:{original:{identity:'fixture'}}};
  for(const [access,expectedDenied,expectedPreview] of [
   [null,true,false],
   [{owner:true,permissions:[]},false,true],
   [{owner:false,permissions:['workspace.read']},false,false]
  ]){
   let call=0;
   const ee={useState:()=>[call++===0?access:'',()=>{}],useEffect:()=>{},cloneElement:(i,props)=>({kind:'clone',props})};
   const make=(type,props)=>({type,props});
   const X0=Symbol('owner-preview'),we={Fragment:Symbol('fragment')};
   const result=new Function('ee','o','r','we','X0','No','ke',real+';return Dy({children:arguments[7]});')(ee,make,make,we,X0,()=>{},x=>x,child);
   assert.equal(result.type,we.Fragment);
   const [preview,cloned]=result.props.children;
   assert.equal(preview?.type===X0,expectedPreview);
   assert.equal(cloned.kind,'clone');
   assert.equal(cloned.props.original.identity,'fixture');
   assert.equal(cloned.props.original.accessDenied,expectedDenied);
   assert.equal(cloned.props.accessDenied,expectedDenied);
  }
  assert.equal((src.match(/r\(X0,\{\}\)/g)||[]).length,1,'preview only inside authenticated branch');
  assert.match(src,/i&&accessDenied\?o\("main",\{className:"card",children:\[r\("p",\{role:"alert"/);
 }
});
