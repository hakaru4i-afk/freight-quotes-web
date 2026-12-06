import {createHash} from 'node:crypto';
// Recognize archived process snapshots only when their exact source and transformation are proved.
export function reviewStagingHistoryDelta(path,before,after,readBlob){
  if(typeof readBlob!=='function')return false;
  const match=/^test\/process-history\/(\d{8}-logic-\d+(?:-[a-z0-9-]+)?)\/(.+)$/.exec(path);
  if(!match)return false;
  const [,version,relative]=match,prefix='test/process-history/'+version+'/',root=path.slice(5);
  if(before.has(root)||after.has(root))return false;
  const identity=/^100644:[a-f0-9]{40}$/;
  const read=id=>{
    if(!identity.test(id??''))throw Error('invalid blob');
    const bytes=readBlob(id.slice(7));
    if(!Buffer.isBuffer(bytes)||'100644:'+createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==id)throw Error('blob identity mismatch');
    const s=bytes.toString('utf8');if(!Buffer.from(s).equals(bytes))throw Error('invalid text');return s;
  };
  const mapTransform=(s,archive)=>{
    const link=/<a href="business-process-current\.drawio">[^<]*<\/a>/g;
    if([...s.matchAll(link)].length!==1)throw Error('archive link mismatch');
    let next=s.replace(link,'<span>Редактируемый исходник Draw.io — инженерный архив</span>');
    if(archive){
      const history=/<a href="process-history\/((?:\d{8}-logic-\d+(?:-[a-z0-9-]+)?\/process-map\.html)|process-map-\d{8}\.html)">/g;
      if([...next.matchAll(history)].length!==2)throw Error('archive relocation mismatch');
      next=next.replace(history,'<a href="../$1">');
    }
    return next;
  };
  try{
    if(before.has(path)){
      if(relative!=='process-map.html'||before.get(path)===after.get(path))return false;
      const model=prefix+'business-process-model.json';
      if(before.get(model)!==after.get(model)||JSON.parse(read(before.get(model))).version!==version)return false;
      return mapTransform(read(before.get(path)),false)===read(after.get(path));
    }
    // A newly archived version must be a complete copy of the previous live Staging model and its exact manifest assets.
    if([...before.keys()].some(p=>p.startsWith(prefix)))return false;
    const manifest=JSON.parse(read(before.get('test/processes/manifest.json'))),model=JSON.parse(read(before.get('test/business-process-model.json')));
    if(manifest.version!==version||model.version!==version||JSON.stringify(manifest.modelSnapshot)!==JSON.stringify(model)||manifest.modelSha256!==createHash('sha256').update(JSON.stringify(model)).digest('hex'))return false;
    if(!Array.isArray(manifest.files)||!manifest.files.includes('process-map.html')||!manifest.files.includes('business-process-current.svg')||manifest.files.includes('business-process-model.json'))return false;
    const files=[...manifest.files,'business-process-model.json'];
    if(new Set(files).size!==files.length||!files.every(p=>/^(?:business-process-current\.(?:svg|drawio)|business-process-model\.json|process-map\.html|processes\/(?:[A-Za-z0-9_-]+\.svg|overview\.mmd))$/.test(p)))return false;
    if(!files.includes(relative)||JSON.stringify([...after.keys()].filter(p=>p.startsWith(prefix)).sort())!==JSON.stringify(files.map(p=>prefix+p).sort()))return false;
    return files.every(p=>{
      const a=before.get('test/'+p),b=after.get(prefix+p);
      if(!identity.test(a??'')||!identity.test(b??''))return false;
      return p==='process-map.html'?mapTransform(read(a),true)===read(b):a===b;
    });
  }catch{return false;}
}
