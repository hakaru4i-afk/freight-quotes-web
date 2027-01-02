import {createHash} from 'node:crypto';
const identity=/^100644:[a-f0-9]{40}$/;
const readText=(id,readBlob)=>{
  if(!identity.test(id??''))throw Error('invalid blob');
  const bytes=readBlob(id.slice(7));
  if(!Buffer.isBuffer(bytes)||'100644:'+createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==id)throw Error('blob identity mismatch');
  const s=bytes.toString('utf8');if(!Buffer.from(s).equals(bytes))throw Error('invalid text');return s;
};
const single=(source,re)=>{const a=[...source.matchAll(re)];if(a.length!==1)throw Error('ambiguous reference');return a[0];};

// Only the already reviewed UI projection may replace these exact references.
// Production uses content digests. Staging uses the Git cache keys from its build.
export function reviewFrontendEntrypoints(before,after,readBlob,plan){
  const script='lw-premium-landing-20261108.js',style='p001-entry.css',image='p001-workspace.jpg';
  const names=['index.html',script,style,image];
  if(!plan?.root||!plan.stage||Object.keys(plan.root).length!==names.length||!names.every(name=>Object.hasOwn(plan.root,name)))return false;
  const landing=/<script src="\.\/lw-premium-landing-20261108\.js\?v=([a-f0-9]{12,40})" defer><\/script>/g;
  const app=/<script type="module" src="\.\/app\.js\?v=([a-f0-9]{12})"><\/script>/g;
  const anchor=/<link rel="stylesheet" href="\.\/owner-register-task-actions-20261121\.css\?v=[a-f0-9]{12}">/g;
  try{
    if(before.get('app.js')!==after.get('app.js')||before.get(script)!==before.get('test/'+script)||before.get(script)===after.get(script))return false;
    for(const name of [script,style,image]){
      if(!identity.test(after.get(name)??'')||after.get(name)!==after.get('test/'+name))return false;
      if(name!==script&&(before.has(name)||before.has('test/'+name)))return false;
    }
    for(const prefix of ['', 'test/']){
      const old=readText(before.get(prefix+'index.html'),readBlob);
      const next=readText(after.get(prefix+'index.html'),readBlob);
      const projection=prefix?plan.stage:plan.root;
      if(createHash('sha256').update(next).digest('hex')!==projection['index.html'])return false;
      if(old.includes(style)||old.split('./'+script).length!==2||old.split('./app.js').length!==2)return false;
      const code=single(old,landing),appTag=single(old,app),link=single(old,anchor);
      if(appTag[1]!==before.get(prefix+'app.js')?.slice(7,19))return false;
      if(prefix&&code[1]!==before.get(prefix+script)?.slice(7,19))return false;
      const key=name=>prefix?after.get(prefix+name).slice(7,19):projection[name].slice(0,16);
      const css='<link rel="stylesheet" href="./'+style+'?v='+key(style)+'">';
      const expected=old.replace(code[0],code[0].replace(code[1],key(script)))
        .replace(appTag[0],appTag[0].replace(appTag[1],after.get(prefix+'app.js').slice(7,19)))
        .replace(link[0],link[0]+css);
      if(expected!==next)return false;
    }
    return true;
  }catch{return false;}
}

// Verify the exact shared filter script installation without treating arbitrary HTML divergence as parity.
export function reviewFilterEntrypoints(before,after,readBlob,reviewBuildMarkerDelta){
  if(typeof readBlob!=='function'||typeof reviewBuildMarkerDelta!=='function')return false;
  const script='owner-answer-filters-20261124.js';
  const read=id=>readText(id,readBlob);
  const tag=/<script defer src="\.\/owner-answer-filters-20261124\.js\?v=([a-f0-9]+)"><\/script>/g;
  const app=/\.\/app\.js\?v=([a-f0-9]{12,40})/g;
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
