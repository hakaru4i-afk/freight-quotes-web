/* Staging Issue #47: late-rate preparation. Uses canonical portal fetch/Auth; no separate credentials. */
(function(){
"use strict";
if(!location.pathname.includes("/test/"))return;
const query=new URLSearchParams(location.search);
const page=query.get("page")||"";
const quotePage=page==="quote";
const esc=s=>String(s??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
let latest=null,latestError=null,busy=false,refreshPending=null;
let attemptedView=null,actionView=null;
const refreshButton='<button class="btn secondary" type="button" data-late-refresh>Обновить статус поздних ставок</button>';
const actionButtons="#late-bid-controls [data-late-action],#late-bid-controls-owner [data-late-action]";
window.freightLateDraftActive=false;
const quoteOrderInput=()=>document.querySelector('input[aria-label="Номер заказа"]');
function orderCode(input=quoteOrderInput()){return String(query.get("order")||input?.value||"").trim().toUpperCase();}
function ownerOfferPanel(){
 if(location.hash.split("?")[0]!=="#offers")return null;
 return document.querySelector('.cabinet-app[data-cabinet-role="owner"] .cabinet-panel[data-section="offers"]');
}
function carrierOrdersPanel(){
 if(location.hash.split("?")[0]!=="#carrier-orders")return null;
 const cabinet=document.querySelector('.cabinet-app[data-cabinet-role="carrier"]');
 if(!cabinet)return null;
 return cabinet.querySelector('.cabinet-panel[data-section="carrier-orders"] #carrier-orders')||
   cabinet.querySelector('.cabinet-panel[data-section="carrier-orders"]')||
   cabinet.querySelector('.carrier-portal #carrier-orders');
}
function deadlineMs(value){
 const raw=String(value??"").trim();
 if(!raw)return NaN;
 if(/(?:Z|[+-][0-9]{2}:[0-9]{2})$/i.test(raw))return Date.parse(raw);
 const normalized=raw.includes("T")?raw:raw.replace(" ","T");
 return Date.parse(normalized+"+03:00");
}
function locate(){
 if(quotePage){const host=document.querySelector("main .form-shell");if(!host)return null;
 let node=host.querySelector("#late-bid-controls");if(!node){node=document.createElement("section");node.id="late-bid-controls";node.className="section";const heading=host.querySelector(".form-heading");(heading||host).insertAdjacentElement(heading?"afterend":"afterbegin",node);}return node;}
 const carrierHost=carrierOrdersPanel();
 document.querySelectorAll("#late-bid-controls-carrier").forEach(n=>{if(!carrierHost||!carrierHost.contains(n))n.remove();});
 if(carrierHost){
   let node=carrierHost.querySelector("#late-bid-controls-carrier");
   if(!node){node=document.createElement("section");node.id="late-bid-controls-carrier";node.className="section late-bid-carrier-panel";carrierHost.prepend(node);}
   return node;
 }
 // The Owner's late-draft lock belongs ONLY to the offer review section.
 // Do not mount it in <main>: that node is shared by every cabinet tab.
 const host=ownerOfferPanel();
 document.querySelectorAll("#late-bid-controls-owner").forEach(n=>{if(!host||!host.contains(n))n.remove();});
 if(!host)return null;
 let node=host.querySelector("#late-bid-controls-owner");
 if(!node){node=document.createElement("section");node.id="late-bid-controls-owner";node.className="section";host.prepend(node);}
 return node;
}
function status(text,error=false){const root=locate();if(!root)return;let el=root.querySelector("[data-late-status]");if(!el){el=document.createElement("p");el.dataset.lateStatus="";el.setAttribute("role","status");root.append(el);}el.textContent=text;el.style.color=error?"#bd3535":"";}
class WriteOutcomeUnknown extends Error{
 constructor(){super("Результат действия не подтверждён. Обновите состояние перед повтором.");}
}
async function api(path,body,signal){
 let res,data;
 try{
  res=await fetch("/api/late-bid-drafts"+path,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store",signal});
  data=await res.json();
 }catch(error){
  if(body)throw new WriteOutcomeUnknown();
  throw error;
 }
 if(res.ok&&data?.ok===true)return data;
 if(body&&(res.ok||res.status<400||res.status>=500||typeof data?.error!=="string"))throw new WriteOutcomeUnknown();
 throw Error(data?.error||"Ошибка API");
}
function quoteView(data,view){
 actionView=null;
 const root=locate();if(!root)return;
 const order=orderCode();const assigned=(data.assigned||[]).find(i=>i.order_code===order),active=(data.items||[]).find(i=>i.order_code===order&&i.status==="active");
 const old=window.freightLateDraftActive;
 window.freightLateDraftActive=!!active&&data.role==="carrier"&&!!assigned&&!assigned.has_winner;
 window.freightLateDraftOrder=order;
 if(old!==window.freightLateDraftActive)window.dispatchEvent(new Event("freight-late-bid-state"));
 if(!assigned||String(assigned.workflow_status||"").toLowerCase()==="annulled"){root.hidden=true;return;}
 const deadline=deadlineMs(assigned.deadline);const overdue=Number.isFinite(deadline)&&deadline<=Date.now();
 if(!overdue||data.role!=="carrier"){root.hidden=true;return;}
 root.hidden=false;
 const blocked=assigned.has_winner?"По заявке уже выбран победитель. Новые ставки запрещены.":
   assigned.declined?"Отказ от участия зафиксирован. Новая ставка недоступна.":
   assigned.has_bid?"Ваше предложение по заявке уже отправлено.":
   active?"Подготовка поздней ставки активна. Владелец видит её и не может выбрать победителя. Завершите ставку кнопкой в форме или отмените подготовку.":
   "Срок обычного ответа истёк. Вы можете самостоятельно начать позднюю ставку до выбора победителя. Её учёт решает Владелец; штраф за пропуск срока сохраняется.";
 const action=!assigned.has_winner&&!assigned.declined&&!assigned.has_bid;
 root.innerHTML='<h3>Поздняя ставка · '+esc(order)+'</h3><p>'+esc(blocked)+'</p>'+
   (action?'<button class="btn secondary" type="button" data-late-action="'+(active?"cancel":"start")+'" data-notification="'+esc(assigned.notification_id)+'" '+(busy?"disabled":"")+'>'+(active?"Отменить подготовку":"Начать подготовку поздней ставки")+'</button>':"")+refreshButton+'<p data-late-status role="status"></p>';
 actionView=view;
}
function carrierInboxView(data){
 const root=locate();if(!root)return;
 if(data.role!=="carrier"){root.hidden=true;root.innerHTML="";return;}
 const late=(data.assigned||[]).filter(i=>{
  const deadline=deadlineMs(i.deadline);
  return Number.isFinite(deadline)&&deadline<=Date.now()&&!i.has_winner&&!i.declined&&!i.has_bid&&String(i.workflow_status||"").toLowerCase()!=="annulled";
 });
 if(!late.length){root.hidden=false;root.innerHTML=refreshButton;return;}
 root.hidden=false;
 root.className="section late-bid-carrier-panel";
 root.style.cssText="margin:16px 0;padding:16px;border:1px solid #76c6dd;border-radius:12px;background:#102d42;color:#eafaff";
 root.innerHTML='<h3 style="margin:0 0 8px">Просроченные ставки — подача открыта</h3><p>Пока победитель не выбран, вы можете подать позднюю ставку. Её рассмотрение решает Владелец; штраф за пропуск основного срока сохраняется.</p>'+
   late.map(i=>'<div class="late-bid-carrier-row" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin:10px 0;padding:10px 0;border-top:1px solid rgba(118,198,221,.28)"><strong>Заявка '+esc(i.order_code)+'</strong><a class="btn secondary" role="button" aria-label="Подать позднюю ставку по заявке '+esc(i.order_code)+'" style="display:inline-flex;align-items:center;justify-content:center" href="?page=quote&amp;order='+encodeURIComponent(i.order_code)+'">Подать позднюю ставку</a></div>').join("")+refreshButton;
}
function ownerView(data,view){
 actionView=null;
 const root=locate();if(!root)return;
 const active=(data.items||[]).filter(i=>i.status==="active"&&!i.winner_count);
 if(data.role!=="owner"){root.hidden=true;return;}
 root.hidden=false;
 root.innerHTML='<h3>Подготовка поздних ставок · блокировка выбора победителя</h3>'+
  (active.length?'<p>Пока указанные перевозчики готовят позднюю ставку, выбор победителя по соответствующей заявке запрещён на сервере.</p>'+
    active.map(i=>'<div class="notice warning"><strong>'+esc(i.order_code)+'</strong> · '+esc(i.carrier_login)+
    ' · начал: '+esc(new Date(i.started_at).toLocaleString("ru-RU",{timeZone:"Europe/Minsk"}))+
    ' (Минск) <button class="btn secondary" type="button" data-late-action="resolve" data-order="'+esc(i.order_code)+'" data-notification="'+esc(i.notification_id)+'" '+(busy?"disabled":"")+'>Снять зависшую подготовку</button></div>').join(""):
    '<p>Активных поздних ставок нет. Блокировки выбора победителя по этому основанию отсутствуют.</p>')+
   refreshButton+'<p data-late-status role="status"></p>';
 actionView=view;
 lockWinnerButtons(active);
}
const lockedWinnerButtons=new WeakMap();
const winnerLockTitle="Пока готовится поздняя ставка, выбор победителя заблокирован";
function lockWinnerButtons(active){
 const scope=ownerOfferPanel();
 if(!scope)return;
 const orders=new Set(active.map(i=>i.order_code));
 scope.querySelectorAll(".offer-selection-control button").forEach(btn=>{
   if(!btn.textContent.includes("Выбрать этот вариант"))return;
   const row=btn.closest("tr,article,.offer-row");
   const isBlocked=!!row&&[...orders].some(o=>row.textContent.includes(o));
   const previous=lockedWinnerButtons.get(btn);
   if(isBlocked){
    if(!previous)lockedWinnerButtons.set(btn,{disabled:btn.disabled,title:btn.title});
    btn.disabled=true;btn.title=winnerLockTitle;
   }else if(previous){
    if(btn.title===winnerLockTitle){btn.disabled=previous.disabled;btn.title=previous.title;}
    lockedWinnerButtons.delete(btn);
   }
 });
}
function viewContext(){
 const {login=null,role=null}=window.freightAccess??{};
 if(quotePage){
  const panel=document.querySelector("main .form-shell"),input=quoteOrderInput(),order=orderCode(input);
  // The input can detach while the quote shell stays mounted. An existing
  // empty input, in contrast, clears the order and its previous snapshot.
  const pendingOrder=!panel||!input?attemptedView?.order??"":"";
  return {panel:order?panel:null,order:order||pendingOrder,login,role,name:"quote"};
 }
 const route=location.hash.split("?")[0];
 const name=route==="#offers"?"owner":route==="#carrier-orders"?"carrier":null;
 if(!name)return null;
 const panel=name==="owner"?ownerOfferPanel():carrierOrdersPanel();
 return {panel:panel&&!panel.closest("[hidden]")?panel:null,order:"",login,role,name};
}
function sameView(a,b){return !!a&&!!b&&a.name===b.name&&a.order===b.order&&a.login===b.login&&a.role===b.role;}
function showReadError(error){
 const root=locate();
 if(!root)return;
 const message="Проверка поздних ставок: "+error;
 root.hidden=false;
 if(!root.querySelector("[data-late-refresh]"))root.insertAdjacentHTML("beforeend",refreshButton);
 if(root.querySelector("[data-late-status]")?.textContent!==message)status(message,true);
}
function refresh({afterWrite}={}){
 const view=viewContext();
 if(afterWrite){
  // The write belongs to this view even if the form is temporarily detached.
  if(!sameView(view,afterWrite))return;
 }else if(!view?.panel||refreshPending)return;
 refreshPending?.controller.abort();
 if(!sameView(view,attemptedView)){latest=null;latestError=null;}
 attemptedView=view;
 const request={view,controller:new AbortController()};
 refreshPending=request;
 return refreshView(request);
}
async function refreshView(request){
 const {view,controller}=request;
 try{
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
  const data=await api(quotePage?"?order="+encodeURIComponent(view.order):"",undefined,signal);
  const current=viewContext();
  if(refreshPending!==request||!sameView(view,current))return;
  latest=data;latestError=null;
  if(!current.panel)return;
  if(quotePage)quoteView(data,view);
  else if(data.role==="owner")ownerView(data,view);
  else if(data.role==="carrier")carrierInboxView(data);
 }catch(e){
  const current=viewContext();
  if(refreshPending!==request||!sameView(view,current))return;
  actionView=null;
  updateActionButtons();
  if(quotePage)window.freightLateDraftActive=false;
  latestError=e.message;
  if(current.panel)showReadError(latestError);
 }finally{
  if(refreshPending===request){
   refreshPending=null;
   if(!sameView(view,viewContext()))syncView();
  }
 }
}
function updateActionButtons(){
 const disabled=busy||!sameView(viewContext(),actionView);
 document.querySelectorAll(actionButtons).forEach(button=>{button.disabled=disabled;});
}
document.addEventListener("click",async ev=>{
 const hit=ev.target.closest(actionButtons);
 if(!hit||hit.disabled||busy)return;
 const view=viewContext();
 if(!view?.panel?.contains(hit)||!sameView(view,actionView))return;
 ev.preventDefault();
 const action=hit.dataset.lateAction,order=hit.dataset.order||orderCode(),notificationId=hit.dataset.notification;
 let reason="";
 if(action==="resolve"){reason=window.prompt("Причина ручного снятия зависшей подготовки (минимум 10 символов):","")||"";if(reason.length<10)return;}
 if(action==="cancel"&&!window.confirm("Отменить подготовку поздней ставки?"))return;
 busy=true;
 updateActionButtons();
 try{
  await api("",{action,order,notificationId,reason});
  await refresh({afterWrite:view});
 }catch(e){
  if(!sameView(view,viewContext()))return;
  if(e instanceof WriteOutcomeUnknown){
   const pending=refreshPending;
   refreshPending=null;
   pending?.controller.abort();
   actionView=null;
   latestError=e.message;
   showReadError(latestError);
  }else status(e.message,true);
 }finally{busy=false;updateActionButtons();}
});
document.addEventListener("click",ev=>{
 if(quotePage||!latest||latest.role!=="owner"||!ownerOfferPanel())return;
 const btn=ev.target.closest(".offer-selection-control button");
 if(!btn||!btn.textContent.includes("Выбрать этот вариант"))return;
 const row=btn.closest("tr,article,.offer-row");
 const active=(latest.items||[]).filter(i=>i.status==="active"&&!i.winner_count);
 if(row&&active.some(i=>row.textContent.includes(i.order_code))){
   ev.preventDefault();ev.stopImmediatePropagation();
   status("Выбор победителя временно заблокирован: перевозчик готовит позднюю ставку.",true);
 }
},true);
document.addEventListener("click",ev=>{
 const button=ev.target.closest("#late-bid-controls [data-late-refresh],#late-bid-controls-owner [data-late-refresh],#late-bid-controls-carrier [data-late-refresh]");
 if(button&&!busy)void refresh();
});
if(quotePage){document.addEventListener("change",ev=>{if(ev.target.matches('input[name="order"]'))void refresh();});}
function syncView(){
 const view=viewContext();
 if(!view?.panel){
  if(!sameView(view,attemptedView)){attemptedView=null;latest=null;latestError=null;}
  document.querySelectorAll("#late-bid-controls-owner,#late-bid-controls-carrier").forEach(node=>node.remove());
  return;
 }
 if(!sameView(view,attemptedView)){latest=null;latestError=null;void refresh();return;}
 if(latestError){showReadError(latestError);return;}
 if(!latest)return;
 if(quotePage){
  if(!view.panel.querySelector("#late-bid-controls"))quoteView(latest,view);
 }else if(latest.role==="carrier"){
  if(!view.panel.querySelector("#late-bid-controls-carrier"))carrierInboxView(latest);
 }else if(latest.role==="owner"){
  if(!view.panel.querySelector("#late-bid-controls-owner"))ownerView(latest,view);
  else lockWinnerButtons((latest.items||[]).filter(i=>i.status==="active"&&!i.winner_count));
 }
}
new MutationObserver(syncView).observe(document.documentElement,{childList:true,subtree:true});
document.addEventListener("DOMContentLoaded",syncView,{once:true});
window.addEventListener("hashchange",syncView);
syncView();
})();
