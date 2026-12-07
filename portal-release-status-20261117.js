/* SH-01.30.53 / OW-01.30.48: visible release state and version across portal. */
(()=>{'use strict';
if(window.__lwReleaseStatus20261117)return;window.__lwReleaseStatus20261117=true;
const script=document.currentScript;
const base=script?.src||document.baseURI;
const declared=new URL(base).searchParams.get('v')||'';
const rank=value=>{const m=/^SH-(\d{2})\.(\d{2})\.(\d{2}) v$/.exec(value||'');return m?Number(m[1])*10000+Number(m[2])*100+Number(m[3]):null};
const loaded=rank(declared)!==null?declared:'';
const manifest=new URL('./release-status.json',base);
const publishedBuild=new URL('./build-info.json',base);
const publication=new URL('./production-release-manifest.json',base);
const root=document.createElement('aside');
root.id='lw-release-status';root.setAttribute('aria-live','polite');root.hidden=true;
let data=null,collapsed=false,currentRole='',verifiedVersion='',sourceMismatch=false,loadSequence=0;
const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const language=()=>{const x=(document.documentElement.lang||'ru').slice(0,2);return ['ru','en','zh'].includes(x)?x:'ru'};
const tr={
ru:{updating:'Идёт обновление портала',checking:'Публикация проверяется',released:'Обновление опубликовано',failed:'Обновление требует проверки',details:'Что исправлено',hide:'Свернуть',expand:'Версия',reload:'Обновить страницу',register:'Реестр обновлений',stale:'Доступна новая версия',mismatch:'Сведения о версии проверяются'},
en:{updating:'Portal update in progress',checking:'Release under verification',released:'Update published',failed:'Release needs verification',details:'What changed',hide:'Collapse',expand:'Version',reload:'Reload page',register:'Update register',stale:'New version available',mismatch:'Release metadata is being verified'},
zh:{updating:'门户正在更新',checking:'正在验证发布',released:'更新已发布',failed:'发布需要检查',details:'更新内容',hide:'收起',expand:'版本',reload:'刷新页面',register:'更新记录',stale:'发现新版本',mismatch:'正在核对版本信息'}
};
const owner=()=>!!document.querySelector('#root .cabinet-app[data-cabinet-role="owner"],#root .staff-portal[data-cabinet-role="owner"]');
const signed=()=>!!document.querySelector('#root .cabinet-app[data-cabinet-role],#root .staff-portal[data-cabinet-role]');
const stamp=()=>sourceMismatch?(loaded||verifiedVersion||'—'):(data?.version||'—');
function paint(){
 const role=signed()?(owner()?'owner':'staff'):'guest';if(role==='guest'&&!['updating','checking','failed'].includes(data?.status)){root.hidden=true;currentRole=role;return}currentRole=role;
 const t=tr[language()],state=sourceMismatch?'checking':(data?.status||'checking'),newer=!sourceMismatch&&state==='released'&&rank(loaded)!==null&&rank(verifiedVersion)!==null&&rank(verifiedVersion)>rank(loaded);
 const title=sourceMismatch?t.mismatch:newer?t.stale:(t[state]||t.checking);
 // A completed deployment is not an ongoing notification. Keep the change history in 'Что нового'.
 if(state==='released'&&!newer){root.hidden=true;root.dataset.state=state;root.innerHTML='';return}
 const notes=!sourceMismatch&&role==='owner'&&Array.isArray(data?.changes)?data.changes:[];
 root.hidden=false;root.dataset.state=state;root.classList.toggle('is-collapsed',collapsed);
 if(collapsed){root.innerHTML='<button type="button" data-release-toggle="open">'+html(t.expand)+' '+html(stamp())+'</button>';return}
 root.innerHTML='<div class="lw-release-header"><strong>'+html(title)+'</strong><button type="button" data-release-toggle="close" aria-label="'+html(t.hide)+'">×</button></div>'+
 '<div class="lw-release-version">'+html(stamp())+(!sourceMismatch&&role==='owner'&&data?.ownerVersion?' · '+html(data.ownerVersion):'')+'</div>'+
 (role==='owner'&&notes.length?'<div class="lw-release-subtitle">'+html(t.details)+'</div><ul>'+notes.map(n=>'<li>'+html(n)+'</li>').join('')+'</ul>':'')+
 '<div class="lw-release-actions">'+(newer?'<button type="button" data-release-reload="1">'+html(t.reload)+'</button>':'')+
 (role==='owner'?'<a href="#updates">'+html(t.register)+'</a>':'')+'</div>';
}
root.addEventListener('click',e=>{
 const toggler=e.target.closest('[data-release-toggle]');
 if(toggler){collapsed=toggler.dataset.releaseToggle==='close';paint();return}
 if(e.target.closest('[data-release-reload]'))location.reload();
});
async function load(){
 const seq=++loadSequence;
 const read=async source=>{
  const url=new URL(source);url.searchParams.set('t',String(Date.now()));
  const response=await fetch(url.href,{cache:'no-store',redirect:'error'});
  if(!response.ok)throw Error('HTTP '+response.status);
  return response.json();
 };
 try{
  const [next,build,receipt]=await Promise.all([read(manifest),read(publishedBuild),read(publication)]);
  if(seq!==loadSequence)return;
  const v=receipt?.businessVersion;
  const valid=receipt?.environment==='production'&&receipt?.publicationState==='PUBLISHED'&&rank(v)!==null&&
   build?.environment==='production'&&build?.releaseStatus==='PUBLISHED'&&build.releaseVersion===v&&
   typeof receipt.frontendBuild==='string'&&/^[a-f0-9]{20}$/.test(receipt.frontendBuild)&&build.build===receipt.frontendBuild&&
   ['frontendSourceCommit','backendSourceCommit'].every(k=>/^[a-f0-9]{40}$/.test(receipt[k]||'')&&build[k]===receipt[k])&&
   typeof receipt.apiFunction==='string'&&receipt.apiFunction===build.apiFunction;
  if(rank(next?.version)===null||!['updating','checking','released','failed'].includes(next.status))throw Error('INVALID_RELEASE_STATUS');
  // Never advertise an older version as an upgrade; never offer reload based on
  // unconfirmed release metadata, or a single inconsistent CDN response.
  const floor=Math.max(rank(loaded)??-1,rank(verifiedVersion)??-1);
  sourceMismatch=!valid||rank(v)<floor||(next.status==='released'&&next.version!==v)||rank(next.version)<floor;
  if(!sourceMismatch)verifiedVersion=v;
  data=next;
 }catch(_error){
  if(seq!==loadSequence)return;
  sourceMismatch=true;
  if(!data)data={version:loaded||verifiedVersion||'—',status:'checking',changes:[]};
 }
 paint();
}

let tick=false;new MutationObserver(()=>{if(tick)return;tick=true;requestAnimationFrame(()=>{tick=false;const role=signed()?(owner()?'owner':'staff'):'guest';if(role!==currentRole)paint()})}).observe(document.documentElement,{subtree:true,childList:true});
function start(){document.body.append(root);load();setInterval(load,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();

/* Temporary GitHub incident notice, 2026-12-07. Independent of release status. */
(()=>{'use strict';
const id='lw-github-incident-20261207',key='freight.githubIncident.20261207.dismissed';
const copy={
 ru:{title:'Временные технические ограничения',source:'По информации службы поддержки GitHub от 07.12.2026:',actions:'Actions — критический сбой',pages:'Pages — частичное нарушение работы',body:'Возможны задержки обновлений, медленная загрузка и временная недоступность портала. Приносим извинения за неудобства.',link:'Статус GitHub',close:'Закрыть уведомление'},
 en:{title:'Temporary service disruption',source:'As reported by GitHub Support on 7 Dec 2026:',actions:'Actions — major outage',pages:'Pages — partial outage',body:'Updates may be delayed; portal pages may load slowly or become temporarily unavailable. We apologize for the inconvenience.',link:'GitHub Status',close:'Dismiss notice'},
 zh:{title:'临时服务异常',source:'根据 GitHub 支持团队于 2026 年 12 月 7 日发布的信息：',actions:'Actions — 严重故障',pages:'Pages — 部分服务中断',body:'更新可能延迟，门户页面可能加载缓慢或暂时无法访问。敬请谅解。',link:'GitHub 服务状态',close:'关闭通知'}
};
function start(){
 if(document.getElementById(id))return;
 try{if(sessionStorage.getItem(key)==='1')return}catch{}
 const root=document.createElement('aside');root.id=id;root.setAttribute('role','status');
 const head=document.createElement('div'),title=document.createElement('strong'),close=document.createElement('button');
 head.className='lw-incident-head';close.type='button';close.textContent='×';head.append(title,close);
 const source=document.createElement('p'),actions=document.createElement('p'),pages=document.createElement('p'),body=document.createElement('p'),link=document.createElement('a');
 actions.className='lw-incident-critical';pages.className='lw-incident-partial';
 link.href='https://www.githubstatus.com/';link.target='_blank';link.rel='noopener noreferrer';
 function paint(){
  const t=copy[(document.documentElement.lang||'ru').slice(0,2)]||copy.ru;
  title.textContent=t.title;source.textContent=t.source;actions.textContent=t.actions;pages.textContent=t.pages;body.textContent=t.body;link.textContent=t.link;close.setAttribute('aria-label',t.close);
 }
 const observer=new MutationObserver(paint);
 close.addEventListener('click',()=>{try{sessionStorage.setItem(key,'1')}catch{}observer.disconnect();root.remove()});
 paint();root.append(head,source,actions,pages,body,link);document.body.append(root);
 observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
