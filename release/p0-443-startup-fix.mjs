// P0 #443: bounded startup reads only. Never retry authentication or writes.
export async function fqStartupRead(path,{signal,fetcher=globalThis.fetch,timeoutMs=8000,pauseMs=350,report=()=>{}}={}){
 if(path!=="/api/access"&&path!=="/api/session")throw new Error("STARTUP_ROUTE_NOT_ALLOWED");
 const error=code=>Object.assign(new Error(code),{code});
 const retryable=new Set(["NETWORK","TIMEOUT","HTTP_408","HTTP_500","HTTP_502","HTTP_503","HTTP_504","HTTP_546"]);
 const emit=value=>{try{report(value);}catch{}};
 for(let attempt=1;attempt<=2;attempt++){
  if(signal?.aborted)throw error("CANCELLED");
  const controller=new AbortController(),cancel=()=>controller.abort(),started=Date.now();
  signal?.addEventListener("abort",cancel,{once:true});
  let expired=false;
  const timer=setTimeout(()=>{expired=true;controller.abort()},timeoutMs);
  try{
   let response;
   try{response=await fetcher(path,{method:"GET",cache:"no-store",signal:controller.signal});}catch{throw error(signal?.aborted?"CANCELLED":expired?"TIMEOUT":"NETWORK");}
   if(signal?.aborted)throw error("CANCELLED");
   if(expired)throw error("TIMEOUT");
   if(path==="/api/access"&&response.status===403)return {denied:true};
   if(!response.ok)throw error("HTTP_"+response.status);
   let body;
   try{body=await response.json();}catch{throw error(signal?.aborted?"CANCELLED":expired?"TIMEOUT":"INVALID_RESPONSE");}
   if(signal?.aborted)throw error("CANCELLED");
   if(expired)throw error("TIMEOUT");
   if(path==="/api/access"?(!body?.access||typeof body.access.role!=="string"||!Array.isArray(body.access.permissions)):(typeof body?.authenticated!=="boolean"||!(body.role===null||typeof body.role==="string")))throw error("INVALID_RESPONSE");
   if(attempt>1||Date.now()-started>=3000)emit({path,attempt,elapsedMs:Date.now()-started,code:"OK"});
   return body;
  }catch(e){
   if(e.code!=="CANCELLED")emit({path,attempt,elapsedMs:Date.now()-started,code:e.code||"INVALID_RESPONSE"});
   if(attempt===2||!retryable.has(e.code))throw e;
  }finally{clearTimeout(timer);signal?.removeEventListener("abort",cancel);}
  await new Promise((resolve,reject)=>{
   if(signal?.aborted){reject(error("CANCELLED"));return;}
   const done=()=>{signal?.removeEventListener("abort",abort);resolve()};
   const timer=setTimeout(done,pauseMs);
   const abort=()=>{clearTimeout(timer);signal?.removeEventListener("abort",abort);reject(error("CANCELLED"));};
   signal?.addEventListener("abort",abort,{once:true});
  });
 }
}
export function fqStartupMessage(e,language="ru"){
 const code=e?.code||"INVALID_RESPONSE";
 const messages={TIMEOUT:["Сервер не ответил вовремя. Повторите загрузку.","Server response timed out. Try again.","服务器响应超时，请重试。"],NETWORK:["Не удалось подключиться к серверу. Повторите загрузку.","Could not connect to the server. Try again.","无法连接服务器，请重试。"],INVALID_RESPONSE:["Получен некорректный ответ сервера. Повторите загрузку.","Invalid server response. Try again.","服务器响应无效，请重试。"],DENIED:["Права доступа не подтверждены. Повторите загрузку.","Access could not be verified. Try again.","无法确认访问权限，请重试。"],HTTP:["Ошибка сервера (HTTP ","Server error (HTTP ","服务器错误（HTTP "]};
 const lang=language==="en"?1:language==="zh"?2:0;
 if(/^HTTP_[0-9]{3}$/.test(code))return messages.HTTP[lang]+code.slice(5)+(lang===2?"），请重试。":lang===1?"). Try again.":"). Повторите загрузку.");
 return (messages[code]||messages.INVALID_RESPONSE)[lang];
}
const once=(s,a,b)=>{if(s.split(a).length!==2)throw new Error("P0_443_ANCHOR_NOT_UNIQUE:"+a.slice(0,70));return s.replace(a,()=>b);};
export function patchStartup(app){
 const start=app.indexOf('function Dy({children:i})'),end=app.indexOf('function bf(',start);
 if(start<0||end<start||app.includes('function fqStartupRead('))throw new Error('P0_443_GUARD_SCOPE');
 const old=app.slice(start,end),tail=old.indexOf('},[]),m?');
 if(tail<0||!old.includes('fetch("/api/access",{signal:y.signal})')||!old.endsWith(':i}'))throw new Error('P0_443_GUARD_DRIFT');
 const prefix=`function Dy({children:i}){let[c,h]=ee.useState(void 0),[m,d]=ee.useState("");return ee.useEffect(()=>{let g=!0,u=!1,y=null,N=null;async function w(event){if(!g||u||(document.hidden&&N!==null&&event?.type!=="focus"))return;u=!0,y=new AbortController;try{let R=await fqStartupRead("/api/access",{signal:y.signal,report:fqStartupReport});if(!g)return;if(R.denied){let revoked=N==="REVOKED"||(N!==null&&N!=="DENIED");N=revoked?"REVOKED":"DENIED",window.freightAccess=null,h(null),d(revoked?fqStartupMessage({code:"DENIED"},dn):"");return}let T=JSON.stringify(R.access);T!==N&&(N=T,window.freightAccess=R.access,h(R.access),window.dispatchEvent(new Event("freight-access-updated"))),d("")}catch(e){g&&N===null&&e.code!=="CANCELLED"&&d(fqStartupMessage(e,dn))}finally{u=!1,y=null}}w();let b=setInterval(w,3e4);return window.addEventListener("focus",w),document.addEventListener("visibilitychange",w),()=>{g=!1,y&&y.abort(),clearInterval(b),window.removeEventListener("focus",w),document.removeEventListener("visibilitychange",w)}`;
 let guard=prefix+old.slice(tail);
 guard=once(guard,'children:ke(m)}),r(No,{})','children:m}),r("button",{className:"btn",onClick:()=>location.reload(),children:ke("\\u041F\\u043E\\u0432\\u0442\\u043E\\u0440\\u0438\\u0442\\u044C")}),r(No,{})');
 guard=guard.slice(0,-3)+':ee.cloneElement(i,{accessDenied:c===null,key:c===null?"anonymous":"verified"})}';
 app=app.slice(0,start)+fqStartupRead.toString()+'\n'+fqStartupMessage.toString()+'\nfunction fqStartupReport(event){console.warn("FQ_STARTUP_READ",event)}\n'+guard+app.slice(end);
 const a=app.indexOf('function ny(){'),b=app.indexOf('var ry=',a);if(a<0||b<a)throw new Error('P0_443_SESSION_SCOPE');
 const session=app.slice(a,b),t=session.indexOf('},[]),i===void 0');if(t<0||!session.includes('fetch("/api/session",{signal:u.signal})'))throw new Error('P0_443_SESSION_DRIFT');
 const sessionPrefix=`function ny({accessDenied=false}={}){let[i,c]=(0,qi.useState)(void 0),[h,m]=(0,qi.useState)(""),d=new URLSearchParams(location.search).get("page");return(0,qi.useEffect)(()=>{let g=!0,u=new AbortController;return fqStartupRead("/api/session",{signal:u.signal,report:fqStartupReport}).then(N=>{g&&c(N.role)}).catch(e=>{g&&e.code!=="CANCELLED"&&m(fqStartupMessage(e,dn))}),()=>{g=!1,u.abort()}`;
 let next=sessionPrefix+session.slice(t);
 next=once(next,'},[]),i===void 0','},[]),i&&accessDenied?o("main",{className:"card",children:[r("p",{role:"alert",children:fqStartupMessage({code:"DENIED"},dn)}),r("button",{className:"btn",onClick:()=>location.reload(),children:ke("\\u041F\\u043E\\u0432\\u0442\\u043E\\u0440\\u0438\\u0442\\u044C")}),r(No,{})]}):i===void 0');
 return app.slice(0,a)+next+app.slice(b);
}
export function patchStartupHtml(html){return once(html,'<div id="root"></div>','<div id="root"><main role="status" aria-live="polite" style="padding:24px">Загружаем портал… / Loading… / 正在加载…</main></div>');}
