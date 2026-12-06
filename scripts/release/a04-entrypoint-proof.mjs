import {createHash} from 'node:crypto';
// Verify the exact shared filter script installation without treating arbitrary HTML divergence as parity.
export function reviewFilterEntrypoints(before,after,readBlob,reviewBuildMarkerDelta){
  if(typeof readBlob!=='function'||typeof reviewBuildMarkerDelta!=='function')return false;
  const identity=/^100644:[a-f0-9]{40}$/;
  const script='owner-answer-filters-20261124.js';
  const read=id=>{
    if(!identity.test(id??''))throw Error('invalid blob');
    const bytes=readBlob(id.slice(7));
    if(!Buffer.isBuffer(bytes)||'100644:'+createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==id)throw Error('blob identity mismatch');
    const s=bytes.toString('utf8');if(!Buffer.from(s).equals(bytes))throw Error('invalid text');return s;
  };
  const tag=/<script defer src="\.\/owner-answer-filters-20261124\.js\?v=([a-f0-9]+)"><\/script>/g;
  const app=/\.\/app\.js\?v=([a-f0-9]{12,40})/g;
  const single=(source,re)=>{const a=[...source.matchAll(re)];if(a.length!==1)throw Error('ambiguous reference');return a[0];};
  try{
    const rootScript=after.get(script),stageScript=after.get('test/'+script);
    if(!identity.test(rootScript??'')||rootScript!==stageScript||before.has('test/'+script)||!identity.test(before.get(script)??'')||before.get(script)===rootScript)return false;
    if(!read(rootScript).length||!read(before.get(script)).length)return false;
    if(!identity.test(before.get('app.js')??'')||before.get('app.js')!==after.get('app.js')||!reviewBuildMarkerDelta(before.get('test/app.js'),after.get('test/app.js'),readBlob))return false;
    const oldRoot=read(before.get('index.html')),root=read(after.get('index.html')),oldStage=read(before.get('test/index.html')),stage=read(after.get('test/index.html'));
    const key=rootScript.slice(7,19),newTag='<script defer src="./'+script+'?v='+key+'"></script>';
    const oldTag=single(oldRoot,tag)[0];
    if(single(root,tag)[0]!==newTag||single(stage,tag)[0]!==newTag||oldStage.includes(script))return false;
    if(!root.endsWith(newTag+'</body></html>')||!stage.endsWith(newTag+'</body></html>'))return false;
    if(oldRoot.replace(oldTag,newTag)!==root)return false;
    const oldApp=single(oldStage,app),newApp=single(stage,app);
    if(oldApp[1]!==before.get('test/app.js').slice(7,19)||newApp[1]!==after.get('test/app.js').slice(7,19))return false;
    if(!oldStage.endsWith('</body></html>'))return false;
    return oldStage.replace(oldApp[0],newApp[0]).replace(/<\/body><\/html>$/,newTag+'</body></html>')===stage;
  }catch{return false;}
}
