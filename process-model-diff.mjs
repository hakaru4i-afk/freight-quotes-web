import {processEdges} from './process-model-graph.mjs?v=e0e602c130b51fb75897';
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
export function diffProcessModels(before,after){
 const changes=[];for(const field of ['version','scope','decisions','roles','overview','registeredSources','feedbackRecovery'])if(JSON.stringify(stable(before[field]))!==JSON.stringify(stable(after[field])))changes.push({process:'MODEL',field,before:before[field],after:after[field]});const beforeRoles=Object.keys(before.roles),afterRoles=Object.keys(after.roles),value=(n,key,i,roles)=>key==='position'?(n.position||{x:60+roles.indexOf(n.role)*260,y:70+i*130}):(n[key]??'');
 if(JSON.stringify(beforeRoles)!==JSON.stringify(afterRoles))changes.push({process:'MODEL',field:'roleOrder',before:beforeRoles,after:afterRoles});
 for(const old of before.processes)if(!after.processes.some(p=>p.id===old.id))changes.push({process:old.id,field:'process',before:old.title,after:null});
 for(const p of after.processes){const old=before.processes.find(x=>x.id===p.id);if(!old){changes.push({process:p.id,field:'process',before:null,after:p.title});continue;}
  for(const field of ['title','agreed','actual','optimal','exceptions','risks','verification','logicStatus','technicalStatus','overviewRole'])if(JSON.stringify(stable(p[field]))!==JSON.stringify(stable(old[field])))changes.push({process:p.id,field,before:old[field],after:p[field]});
  for(const n of old.nodes)if(!p.nodes.some(x=>x.id===n.id))changes.push({process:p.id,node:n.id,field:'removed',before:n.title,after:null});
  for(const [i,n]of p.nodes.entries()){const oi=old.nodes.findIndex(x=>x.id===n.id),previous=old.nodes[oi];if(!previous){changes.push({process:p.id,node:n.id,field:'added',before:null,after:n.title});continue;}
   for(const field of ['title','role','assignee','detail','type','status','alsoRoles','position']){const a=value(previous,field,oi,beforeRoles),b=value(n,field,i,afterRoles);if(JSON.stringify(stable(a))!==JSON.stringify(stable(b)))changes.push({process:p.id,node:n.id,field,before:a,after:b});}}
  const edges=m=>(m.edges||processEdges(m).map(e=>({from:m.nodes[e.from].id,to:m.nodes[e.to].id,condition:e.label||''}))).map(e=>stable({from:e.from,to:e.to,condition:e.condition||''})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if(JSON.stringify(edges(old))!==JSON.stringify(edges(p)))changes.push({process:p.id,field:'transitions',before:edges(old),after:edges(p)});
 }return changes;
}
