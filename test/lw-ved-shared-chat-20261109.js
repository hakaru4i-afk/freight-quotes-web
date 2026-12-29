/* VED-CHAT-01: actual shared Owner/Carrier/VED conversation via /api/chats. No canned templates. */
(()=>{"use strict";
const SELECTOR=".lw-ved-chat-mount";
const escape=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const trim=v=>String(v||"").trim();
const winnerName=x=>trim(x?.carrier_name)||trim(x?.carrier_login)||"Не указан сервером";
const labelTime=value=>{
 if(!value)return "";
 const d=new Date(value);
 return Number.isNaN(d.valueOf())?String(value).slice(0,30):d.toLocaleString("ru-RU",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",year:"numeric",timeZone:"Europe/Minsk"});
};
let active=null;
async function api(path,body){
 const cfg=body===undefined?{method:"GET",credentials:"same-origin",cache:"no-store",headers:{"Accept":"application/json"}}:
  body instanceof FormData?{method:"POST",credentials:"same-origin",body}:
  {method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
 const res=await fetch(path,cfg);
 const data=await res.json().catch(()=>({error:"Сервер не вернул ответ"}));
 if(!res.ok||data.error)throw Error(data.error||"HTTP "+res.status);
 return data;
}
function notify(root,message,error=false){
 const el=root.querySelector("[data-vc-status]");
 if(el){el.textContent=message;el.dataset.error=error?"true":"false";}
}
function renderShell(root,order){
 root.innerHTML='<div class="lw-ved-chat-layout">'+
   '<div class="lw-ved-chat-header"><div><strong>Чат перевозки · '+escape(order)+'</strong>'+
   '<small data-vc-winner>Победитель: загружаем…</small><small>Общий чат: Владелец · ВЭД · Победитель</small></div>'+
   '<button type="button" data-vc-refresh>Обновить</button></div>'+
   '<div class="lw-ved-chat-thread" role="log" aria-label="История сообщений" aria-live="polite">'+
   '<p class="lw-ved-chat-placeholder">Загружаем переписку…</p></div>'+
   '<p data-vc-access role="status" hidden style="padding:10px 17px;margin:0;color:#18344f"></p>'+
   '<form data-vc-send class="lw-ved-chat-composer" hidden>'+
   '<label>Ваше сообщение<textarea name="body" rows="3" maxlength="6000" placeholder="Напишите сообщение…" aria-label="Сообщение"></textarea></label>'+
   '<label class="lw-ved-chat-files">Прикрепить файлы (до 5)<input name="files" type="file" multiple></label>'+
   '<div class="lw-ved-chat-send-row"><span data-vc-status role="status" aria-live="polite"></span>'+
   '<button type="submit" data-vc-submit>Отправить</button></div></form></div>';
}
function renderMessages(root,payload){
 if(!root.isConnected)return;
 const thread=root.querySelector(".lw-ved-chat-thread");
 if(!thread)return;
 const wasNearBottom=thread.scrollHeight-thread.scrollTop-thread.clientHeight<85;
 const messages=Array.isArray(payload.messages)?payload.messages:[];
 const html=messages.length?messages.map(m=>{
  const mine=String(m.sender_id||"")===String(payload.viewer||"");
  const name=trim(m.sender_name)||({owner:"Владелец",carrier:"Перевозчик",logistic:"ВЭД"})[m.sender_role]||trim(m.sender_role)||"Участник";
  const files=(Array.isArray(m.files)?m.files:[]).map(f=>'<a class="lw-ved-chat-file" download href="/api/chat-files?id='+encodeURIComponent(String(f.id||""))+'">📎 '+escape(f.name||"Файл")+'</a>').join("");
  return '<article class="lw-ved-chat-message'+(mine?" mine":"")+'"><div class="lw-ved-chat-meta"><strong>'+
   escape(name)+'</strong><time>'+escape(labelTime(m.created))+'</time></div>'+
   (m.body?'<p>'+escape(m.body)+'</p>':"")+(files?'<div class="lw-ved-chat-attachments">'+files+'</div>':"")+'</article>';
 }).join(""):'<p class="lw-ved-chat-placeholder">Сообщений пока нет. Напишите первое сообщение.</p>';
 const current=thread.innerHTML;
 if(current!==html){thread.innerHTML=html;if(wasNearBottom||!root.dataset.chatRendered)thread.scrollTop=thread.scrollHeight;}
 root.dataset.chatRendered="yes";
 const form=root.querySelector("[data-vc-send]");
 const canWrite=payload.writable===true;
 const winner=root.querySelector("[data-vc-winner]");if(winner)winner.textContent="Победитель: "+winnerName(payload.chat);
 const access=root.querySelector("[data-vc-access]");if(access){access.hidden=canWrite;access.textContent=canWrite?"":(payload.reason||"Переписка доступна только для просмотра");}
 if(form){form.hidden=!canWrite;form.querySelector("button[type=submit]").disabled=!canWrite;}
 if(!canWrite){
  const msg=payload.reason||"Переписка доступна только для просмотра";
  notify(root,msg,false);
 }
}
// Only reuse the already authorized list inside the same load action. Never share it
// across sessions, preview selections, navigation, or a later click. The detail GET
// still goes through the normal server authorization; opening a new chat still resolves afresh.
function chatListScope(){
 const access=window.freightAccess;
 if(!access||typeof access.login!=="string"||!access.login||typeof access.role!=="string"||!access.role)return null;
 try{return {access,login:access.login,role:access.role,path:location.pathname,
  preview:[sessionStorage.getItem("freight-production-ooclsrndeygojtofuyte-preview"),sessionStorage.getItem("freight-staging-ibclzdkxiozbzmniiygv-preview")]};}catch{return null;}
}
function sameChatListScope(scope){
 const now=chatListScope();
 return !!scope&&!!now&&scope.access===now.access&&scope.login===now.login&&scope.role===now.role&&scope.path===now.path&&scope.preview.every((value,i)=>value===now.preview[i]);
}
function listedWritableChatId(list,order){
 const chat=(Array.isArray(list?.chats)?list.chats:[]).find(x=>x?.order_code===order&&x.source_kind==="request"&&x.writable===true);
 return typeof chat?.id==="string"&&chat.id.trim()?chat.id:"";
}
async function resolve(order){
 const list=await api("/api/chats");
 const chat=(list.chats||[]).filter(x=>x.order_code===order&&x.source_kind==="request").sort((a,b)=>Number(b.writable===true)-Number(a.writable===true))[0];
 if(chat&&chat.writable!==false)return chat.id;
 const candidate=(list.awards||[]).find(x=>x.order_code===order&&x.source_kind==="request");
 if(!candidate&&chat)return chat.id;
 if(!candidate)throw Error("Общий чат недоступен: перевозка ещё не принята в работу либо доступ ограничен.");
 const opened=await api("/api/chats",{action:"open",kind:"request",sourceId:candidate.source_id,awardId:candidate.award_id});
 if(!opened.id)throw Error("Сервер не подтвердил открытие чата.");
 return opened.id;
}
async function refresh(root,{first=false}={}){
 if(!root?.isConnected||!root.dataset.vedChatId||root.dataset.vedLoading==="true")return;
 root.dataset.vedLoading="true";
 try{
  const requestChatId=root.dataset.vedChatId;
  const result=await api("/api/chats?id="+encodeURIComponent(requestChatId));
  if(root.isConnected&&root.dataset.vedChatId===requestChatId){
   renderMessages(root,result);
   if(result.lastSeq>0&&result.writable!==undefined){
    api("/api/chats",{action:"read",id:root.dataset.vedChatId,seq:result.lastSeq}).catch(()=>{});
   }
   if(first&&result.writable===true)notify(root,"");
  }
 }catch(e){if(root.isConnected)notify(root,"Не удалось обновить чат: "+e.message,true);}
 finally{if(root.isConnected)root.dataset.vedLoading="false";}
}
async function init(root,listed=null){
 const order=trim(root.dataset.lwVedChatOrder);
 if(!order||listed&&(listed.order!==order||!sameChatListScope(listed.scope)))return;
 root.dataset.vedInit=order;
 root.dataset.vedChatId="";
 renderShell(root,order);
 active=root;
 try{
  const id=listed?listed.id:await resolve(order);
  if(!root.isConnected||root.dataset.vedInit!==order)return;
  root.dataset.vedChatId=id;
  await refresh(root,{first:true});
 }catch(e){if(root.isConnected){root.querySelector(".lw-ved-chat-thread").innerHTML='<p class="lw-ved-chat-placeholder">'+escape(e.message)+'</p>';root.querySelector("[data-vc-send]").hidden=true;notify(root,e.message,true);}}
}
let scanScheduled=false;
const PAGE_ID="lw-ved-chat-page";
const chatTitle=()=>/^zh/i.test(document.documentElement.lang)?"询价聊天":
 /^en/i.test(document.documentElement.lang)?"Shipment chats":"Чаты по заявкам";
function vedCabinet(){
 if(document.querySelector('.cabinet-app[data-addressed-logistic="true"]'))return null;
 const cabinet=document.querySelector('.cabinet-app[data-cabinet-role="ved"],.cabinet-app[data-cabinet-role="logistic"],.cabinet-app:not([data-cabinet-role])[data-ved-home-scope="true"]');
 if(cabinet?.dataset.cabinetRole!=="logistic")return cabinet;
 const access=window.freightAccess;
 return access?.role==="logistic"&&access.addressedOnly===false&&Array.isArray(access.permissions)&&
  access.permissions.includes("execution.review")&&access.permissions.includes("chats.read")?cabinet:null;
}
let pageListLoaded=0,pageBusy=false;
function setupPage(){
 const cabinet=vedCabinet();
 if(!cabinet){
  const previous=document.getElementById(PAGE_ID);
  previous?.closest(".cabinet-app")?.classList.remove("lw-ved-chat-active");
  previous?.remove();
  document.querySelector(".lw-ved-chat-menu-link")?.remove();
  return;
 }
 const nav=cabinet.querySelector(".cabinet-sidebar nav");
 if(nav&&!nav.querySelector('a[href="#chats"]')){
  const link=document.createElement("a");link.href="#chats";link.textContent=chatTitle();link.className="lw-ved-chat-menu-link";
  const after=nav.querySelector('a[href="#approved-shipments"]');
  if(after)after.insertAdjacentElement("afterend",link);else nav.append(link);
 }
 const chatLink=nav?.querySelector('.lw-ved-chat-menu-link');
 if(chatLink&&chatLink.textContent!==chatTitle())chatLink.textContent=chatTitle();
 const home=cabinet.querySelector('.cabinet-panel[data-section="overview"]');
 if(!home)return;
 let page=cabinet.querySelector("#"+PAGE_ID);
 if(!page){
  page=document.createElement("section");
  page.id=PAGE_ID;page.className="cabinet-panel lw-ved-chat-page";
  page.innerHTML='<div class="lw-ved-chat-page-heading"><h2>Чаты по заявкам</h2><p>Реальная переписка по принятым перевозкам: Владелец · Перевозчик · ВЭД. Без шаблонных сообщений.</p></div>'+
   '<div class="lw-ved-chat-orders"><div data-vc-orders>Открываем список чатов…</div><button type="button" data-vc-list-refresh>Обновить список</button></div>'+
   '<div class="lw-ved-chat-mount" data-lw-ved-chat-order=""></div>';
  home.parentElement.append(page);
 }
 const heading=page.querySelector('.lw-ved-chat-page-heading h2');
 if(heading&&heading.textContent!==chatTitle())heading.textContent=chatTitle();
 const current=location.hash==="#chats";
 cabinet.classList.toggle("lw-ved-chat-active",current);
 if(current&&!pageListLoaded&&!pageBusy)loadPageChats(page);
}
async function loadPageChats(page,prefer=""){
 if(pageBusy)return;pageBusy=true;pageListLoaded=Date.now();
 const scope=chatListScope();
 const list=page.querySelector("[data-vc-orders]");if(list)list.textContent="Проверяем доступные перевозки…";
 try{
  const result=await api("/api/chats");
  if(!page.isConnected||scope&&!sameChatListScope(scope))return;
  const dedupe=new Map();
  for(const x of [...(result.chats||[]),...(result.awards||[])]){
   if(x.source_kind!=="request"||!x.order_code)continue;
   const old=dedupe.get(x.order_code);
   if(!old||old.writable===false&&x.writable!==false)dedupe.set(x.order_code,x);
  }
  const options=[...dedupe.values()];
  const desired=prefer||page.querySelector(SELECTOR)?.dataset.lwVedChatOrder||"";
  const chosen=dedupe.has(desired)?desired:(options[0]?.order_code||"");
  if(list)list.innerHTML=options.length?options.map(x=>
   '<button type="button" data-vc-order="'+escape(x.order_code)+'"'+
   (x.order_code===chosen?' class="is-current"':"")+'>'+
   '<span>'+escape(x.order_code)+' · '+escape(winnerName(x))+'</span>'+(Number(x.unread)>0?'<b>'+Number(x.unread)+'</b>':"")+
   '</button>').join(""):'<p>Пока нет перевозок с доступной перепиской.</p>';
  const mount=page.querySelector(SELECTOR);
  if(mount&&chosen&&dedupe.has(chosen)&&mount.dataset.lwVedChatOrder!==chosen){
   mount.dataset.lwVedChatOrder=chosen;
   mount.dataset.vedInit="";
   const id=scope?listedWritableChatId(result,chosen):"";
   void init(mount,id?{id,order:chosen,scope}:null);
  }
  pageListLoaded=Date.now();
 }catch(e){if(page.isConnected&&(!scope||sameChatListScope(scope))&&list)list.textContent="Не удалось получить список чатов: "+e.message;}
 finally{
  pageBusy=false;
  // Revocation/restoration can replace the page while an older list GET is pending.
  // Discard the old result and re-evaluate the *current* authorized page after release of the busy flag.
  // setupPage still gates the new read on the current scope and #chats route.
  if(!page.isConnected||scope&&!sameChatListScope(scope)){pageListLoaded=0;schedule();}
 }
}
document.addEventListener("click",event=>{
 const order=event.target.closest("#"+PAGE_ID+" [data-vc-order]");
 if(order){
  const page=order.closest("#"+PAGE_ID);
  const mount=page?.querySelector(SELECTOR);
  if(mount){
   for(const option of page.querySelectorAll("[data-vc-order]"))option.classList.toggle("is-current",option===order);
   mount.dataset.lwVedChatOrder=order.dataset.vcOrder;
   mount.dataset.vedInit="";
   init(mount);
  }
 }
 const reload=event.target.closest("#"+PAGE_ID+" [data-vc-list-refresh]");
 if(reload)loadPageChats(reload.closest("#"+PAGE_ID));
});

function scan(){
 setupPage();
 for(const el of document.querySelectorAll(SELECTOR)){
  const order=trim(el.dataset.lwVedChatOrder);
  if(order&&el.dataset.vedInit!==order)init(el);
 }
}
function schedule(){
 if(scanScheduled)return;
 scanScheduled=true;
 requestAnimationFrame(()=>{scanScheduled=false;scan();});
}
document.addEventListener("submit",async ev=>{
 const form=ev.target.closest(SELECTOR+" [data-vc-send]");
 if(!form)return;ev.preventDefault();
 const root=form.closest(SELECTOR);
 if(!root?.dataset.vedChatId||form.hidden){notify(root,"Переписка ещё не открыта. Повторите через кнопку «Обновить».",true);return;}
 const body=trim(form.querySelector('[name="body"]').value),files=Array.from(form.querySelector('[name="files"]').files||[]);
 if(!body&&!files.length){notify(root,"Напишите сообщение или прикрепите файл.",true);return;}
 if(files.length>5||files.some(f=>f.size>10*1024*1024)||files.reduce((n,f)=>n+f.size,0)>20*1024*1024){
  notify(root,"Не более 5 файлов: до 10 МБ каждый и 20 МБ всего.",true);return;
 }
 const button=form.querySelector("[data-vc-submit]");button.disabled=true;button.textContent="Отправляем…";
 try{
  const fd=new FormData();fd.set("id",root.dataset.vedChatId);fd.set("requestId",crypto.randomUUID());fd.set("body",body);
  for(const file of files)fd.append("files",file,file.name);
  const response=await api("/api/chats",fd);
  if(!response.ok)throw Error("Отправка не подтверждена сервером");
  form.reset();notify(root,"Сообщение отправлено.");
  await refresh(root);
  window.dispatchEvent(new Event("lw-tasks-changed"));
 }catch(e){notify(root,"Не отправлено: "+e.message,true);}
 finally{button.disabled=form.hidden;button.textContent="Отправить";}
});
document.addEventListener("click",e=>{
 const button=e.target.closest(SELECTOR+" [data-vc-refresh]");
 if(button)refresh(button.closest(SELECTOR));
});
document.addEventListener("keydown",e=>{
 if(e.target.matches(SELECTOR+' textarea[name="body"]')&&e.key==="Enter"&&!e.shiftKey){
  e.preventDefault();e.target.closest("form")?.requestSubmit();
 }
});
new MutationObserver(schedule).observe(document.getElementById("root")||document.documentElement,{childList:true,subtree:true});
new MutationObserver(schedule).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
document.addEventListener("DOMContentLoaded",schedule);
window.addEventListener("hashchange",()=>{pageListLoaded=0;schedule();});
window.addEventListener("freight-access-updated",()=>{pageListLoaded=0;schedule();});
window.addEventListener("lw-addressed-logistic-ready",()=>{pageListLoaded=0;schedule();});
schedule();
})();
