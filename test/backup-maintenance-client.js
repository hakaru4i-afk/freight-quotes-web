/* Backup maintenance — candidate only. No draft payloads stored, no automatic replay. */
(()=>{
 'use strict';
 const w=window,d=document,original=w.fetch.bind(w),PROTOCOL='freight-backup-admission-v1';
 const labels={
  ru:'Создаётся резервная копия. Запись временно недоступна. Не обновляйте страницу: оставьте форму и файлы открытыми. Повторите вручную после окончания.',
  en:'Backup snapshot in progress. Writes are temporarily unavailable. Keep this page, form and files open. Retry manually when maintenance ends.',
  zh:'正在创建备份快照，暂时无法写入。请勿刷新页面，保留当前表单和文件，维护结束后手动重试。'
 };
 let active=false,known=false,inFlight=false,banner=null;
 const lang=()=>{try{const selected=w.localStorage.getItem('freight-language');if(labels[selected])return selected;}catch{}const l=d.documentElement.lang.slice(0,2);return labels[l]?l:'ru';};
 const message=()=>labels[lang()];
 const isApi=input=>{
  try{const u=new URL(input instanceof Request?input.url:String(input),location.href);return (u.origin===location.origin&&u.pathname.startsWith('/api/'))||(/^[a-z0-9]+\.supabase\.co$/.test(u.hostname)&&/^\/functions\/v1\/freight-api(?:-[a-z0-9-]+)?\/api\//.test(u.pathname));}catch{return false;}
 };
 function render(){
  if(!d.body)return;
  if(!active){banner?.remove();banner=null;return;}
  if(!banner){banner=d.createElement('aside');banner.id='freight-backup-maintenance';banner.setAttribute('role','status');banner.setAttribute('aria-live','polite');banner.style.cssText='position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483640;padding:12px 16px;border:1px solid #e6b849;border-radius:10px;background:#fff3cd;color:#3d3100;font:600 14px/1.5 system-ui;box-shadow:0 3px 14px #0003;pointer-events:none;';d.body.appendChild(banner);}
  if(banner.textContent!==message())banner.textContent=message();
 }
 function setState(next){active=next;known=true;render();}
 function blocked(input,init,response){return isApi(input)&&response.status===503&&response.headers.get('X-Freight-Maintenance')==='backup';}
 w.fetch=async(input,init)=>{
  const response=await original(input,init);
  if(!blocked(input,init,response))return response;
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
  if(inFlight)return;inFlight=true;
  try{
   const r=await original('/api/backup-maintenance',{method:'GET',cache:'no-store',signal:AbortSignal.timeout(5000)});
   if(!r.ok)return;const x=await r.json();
   if(x.protocol===PROTOCOL&&typeof x.maintenance==='boolean')setState(x.maintenance);
  }catch{}finally{inFlight=false;render();}
 }
 // An unsupported or unavailable status endpoint must not clear a known lock.
 w.addEventListener('focus',poll);d.addEventListener('visibilitychange',()=>{if(!d.hidden)void poll();});
 d.addEventListener('DOMContentLoaded',()=>{render();void poll();},{once:true});
 w.setInterval(()=>{if(!d.hidden)void poll();},10000);
 if(d.readyState!=='loading')void poll();
})();
