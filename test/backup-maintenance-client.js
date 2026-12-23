/* Backup maintenance — candidate only. No draft payloads stored, no automatic replay. */
(()=>{
 'use strict';
 const w=window,d=document,original=w.fetch.bind(w),PROTOCOL='freight-backup-admission-v1';
 const labels={
  ru:'Создаётся резервная копия. Запись временно недоступна. Не обновляйте страницу: оставьте форму и файлы открытыми. Повторите вручную после окончания.',
  en:'Backup snapshot in progress. Writes are temporarily unavailable. Keep this page, form and files open. Retry manually when maintenance ends.',
  zh:'正在创建备份快照，暂时无法写入。请勿刷新页面，保留当前表单和文件，维护结束后手动重试。'
 };
 const titles={ru:'Идут технические работы',en:'Maintenance in progress',zh:'系统维护中'};
 const checkLabels={ru:'Проверить окончание техработ',en:'Check maintenance status',zh:'检查维护状态'};
 let active=false,rejections=0,inFlight=false,banner=null,title=null,detail=null,check=null;
 const lang=()=>{try{const selected=w.localStorage.getItem('freight-language');if(labels[selected])return selected;}catch{}const l=d.documentElement.lang.slice(0,2);return labels[l]?l:'ru';};
 const message=()=>labels[lang()];
 const isApi=input=>{
  try{const u=new URL(input instanceof Request?input.url:String(input),location.href);return (u.origin===location.origin&&u.pathname.startsWith('/api/'))||(/^[a-z0-9]+\.supabase\.co$/.test(u.hostname)&&/^\/functions\/v1\/freight-api(?:-[a-z0-9-]+)?\/api\//.test(u.pathname));}catch{return false;}
 };
 function render(){
  if(!d.body)return;
  if(!active){if(banner?.open)banner.close();banner?.remove();banner=title=detail=check=null;return;}
  if(!banner){
   banner=d.createElement('dialog');banner.id='freight-backup-maintenance';
   banner.setAttribute('aria-labelledby','freight-maintenance-title');
   banner.setAttribute('aria-describedby','freight-maintenance-detail');
   banner.style.cssText='max-width:min(32rem,calc(100vw - 3rem));box-sizing:border-box;padding:1.75rem;border:1px solid #e6b849;border-radius:1rem;background:#fff3cd;color:#3d3100;font:16px/1.5 system-ui;box-shadow:0 0 0 100vmax #161c2bf0;';
   title=d.createElement('h1');title.id='freight-maintenance-title';title.tabIndex=-1;
   title.style.cssText='margin:0 0 .75rem;font:700 1.5em/1.2 system-ui;';
   detail=d.createElement('p');detail.id='freight-maintenance-detail';detail.style.margin='0';
   check=d.createElement('button');check.id='freight-backup-maintenance-check';check.type='button';
   check.style.cssText='margin-top:1rem;padding:.65rem 1rem;border:1px solid #9a6a13;border-radius:.5rem;background:white;color:#3d3100;font:inherit;cursor:pointer';
   check.addEventListener('click',()=>poll());
   banner.append(title,detail,check);
   banner.addEventListener('cancel',e=>e.preventDefault());
   d.body.appendChild(banner);
  }
  title.textContent=titles[lang()];
  detail.textContent=message();
  check.textContent=checkLabels[lang()];check.disabled=inFlight;
  if(!banner.open){banner.showModal();title.focus();}
 }
 function setState(next){active=next;render();}
 function blocked(input,init,response){return isApi(input)&&response.status===503&&response.headers.get('X-Freight-Maintenance')==='backup';}
 w.fetch=async(input,init)=>{
  const response=await original(input,init);
  if(!blocked(input,init,response))return response;
  // Invalidate a status request already in flight, even if its JSON has
  // arrived but the browser has not yet finished parsing it.
  rejections++;
  const body=await response.clone().json().catch(()=>null);
  if(body?.code!=='BACKUP_MAINTENANCE')return response;
  setState(true);
  const method=String(init?.method||(input instanceof Request?input.method:'GET')).toUpperCase();
  // Stop unconditional success handlers (logout, form resets, file removal).
  // Never resend an operation or serialize its body to persistent storage.
  if(!['GET','HEAD','OPTIONS'].includes(method)){
   const error=new Error(message());error.name='BackupMaintenanceError';error.code='BACKUP_MAINTENANCE';error.status=503;throw error;
  }
  const headers=new Headers(response.headers);headers.delete('content-length');
  return new Response(JSON.stringify({...body,error:message(),message:message()}),{status:503,headers});
 };
 async function poll(){
  if(inFlight)return;inFlight=true;if(check)check.disabled=true;
  const atStart=rejections;
  try{
   const r=await original('/api/backup-maintenance',{method:'GET',cache:'no-store',signal:AbortSignal.timeout(5000)});
   if(!r.ok)return;const x=await r.json();
   if(x.protocol===PROTOCOL&&typeof x.maintenance==='boolean'&&atStart===rejections)setState(x.maintenance);
  }catch{}finally{inFlight=false;render();}
 }
 // The status endpoint remains fail-closed. No periodic or focus reads:
 // one initial check, or an explicit click on the maintenance dialog.
 if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',()=>{render();void poll();},{once:true});
 else void poll();
})();
