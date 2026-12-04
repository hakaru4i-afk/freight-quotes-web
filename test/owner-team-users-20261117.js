/* OW-USERS-20261117: 7 Owner-created cabinets and independently protected deletion. */
(()=>{"use strict";
if(window.__owUsers20261117)return;window.__owUsers20261117=true;
const tr={
ru:{retry:"Повторить",roleUnavailable:"Справочник ролей недоступен",carrier:"Создать перевозчика",supplier:"Создать поставщика",purchasing:"Создать сотрудника закупок",certification:"Создать сотрудника сертификации",logistic:"Создать сотрудника ВЭД",designer:"Создать дизайнера",content:"Создать контент-менеджера",remove:"Удалить пользователя",login:"Логин",name:"Имя сотрудника",password:"Пароль (от 12 символов)",create:"Создать сотрудника",cancel:"Отмена",save:"Создать",delete:"Удалить учётную запись",select:"Выберите пользователя",confirm:"Повторите точный логин для удаления",warning:"Удаление отзывает сессии, но история заявок и документов сохраняется. Аккаунты с обязательными связями защищены.",successCreate:"Пользователь создан",successDelete:"Пользователь удалён",failed:"Ошибка",busy:"Выполнение…",note:"Дизайнер и контент-менеджер — отдельные роли.",vedNote:"ВЭД (роль logistic): только выигравшие перевозки, документы, задачи перед ПТО и чаты; без ранних ставок и чужих заявок.",newRights:"Сотрудник создаётся с ролью кабинета; дополнительные права владелец назначит отдельно."},
en:{retry:"Retry",roleUnavailable:"The role catalog is unavailable",carrier:"Create carrier",supplier:"Create supplier",purchasing:"Create purchasing employee",certification:"Create certification employee",logistic:"Create foreign-trade employee",designer:"Create designer",content:"Create content manager",remove:"Delete user",login:"Login",name:"Full name",password:"Password (12+ characters)",create:"Create employee",cancel:"Cancel",save:"Create",delete:"Delete account",select:"Select user",confirm:"Retype the exact login to delete",warning:"Deletion revokes sessions and preserves shipment/document history. Accounts with linked records are protected.",successCreate:"User created",successDelete:"User deleted",failed:"Error",busy:"Saving…",note:"Designer and content manager are distinct.",vedNote:"Foreign trade (logistic role): only winning shipments, documents, pre-customs tasks and chats; no early bids.",newRights:"Create the cabinet now; the Owner can assign additional permissions later."},
zh:{retry:"重试",roleUnavailable:"无法获取角色列表",carrier:"创建承运商",supplier:"创建供应商",purchasing:"创建采购员工",certification:"创建认证员工",logistic:"创建外贸员工",designer:"创建设计师",content:"创建内容经理",remove:"删除用户",login:"用户名",name:"姓名",password:"密码（至少12位）",create:"创建员工",cancel:"取消",save:"创建",delete:"删除账号",select:"选择用户",confirm:"重新输入准确用户名以确认删除",warning:"删除会撤销会话并保留运输和文件记录；有关联记录的账号受到保护。",successCreate:"用户已创建",successDelete:"用户已删除",failed:"错误",busy:"正在保存…",note:"设计师和内容经理是独立角色。",vedNote:"外贸（logistic）：仅获胜运单、文件、清关前任务和聊天；不显示早期报价。",newRights:"先创建账号，其他权限由所有者稍后授予。"}
};
const locale=()=>{const l=(document.documentElement.lang||"ru").toLowerCase();return tr[l.slice(0,2)]||tr.ru};
const el=(tag,attrs={},text)=>{const node=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==="class")node.className=v;else if(k==="type")node.type=v;else node.setAttribute(k,v)}if(text!=null)node.textContent=text;return node};
const api=async payload=>{const res=await fetch("/api/team",payload?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),cache:"no-store"}:{cache:"no-store"});const data=await res.json().catch(()=>({}));if(!res.ok||data.error)throw new Error(data.error||"HTTP "+res.status);return data};
function ownerTeam(){
 const owner=document.querySelector('#root .cabinet-app[data-cabinet-role="owner"],#root .staff-portal[data-cabinet-role="owner"]');
 if(!owner)return null;
 const area=owner.querySelector('.cabinet-panel[data-section="team"]');
 if(!area)return null;
 const h=[...area.querySelectorAll("h1,h2,h3")].find(e=>/пользователи\s+и\s+права|users\s+(?:and|&)\s+rights|用户/.test((e.textContent||"").trim().toLowerCase()));
 // Wait for the real People & Rights card. Never mount controls on the outer team panel.
 return h?.closest("section.card")||null;
}
function dialog(mode,role){
 const t=locale(),bg=el("div",{class:"ow-users-backdrop",role:"presentation"}),form=el("form",{class:"ow-users-dialog",role:"dialog","aria-modal":"true","aria-label":mode==="delete"?t.delete:t.create});
 const title=el("h3",{},mode==="delete"?t.delete:(Object.hasOwn(t,role)?t[role]:t.create));
 const note=el("p",{class:"ow-users-note"},mode==="delete"?t.warning:role==="logistic"?t.vedNote:["purchasing","certification"].includes(role)?t.newRights:t.note);
 form.append(title,note);let login,pass,name,sel;
 const field=(label,input)=>{const wrap=el("label",{class:"ow-users-field"});wrap.append(el("span",{},label),input);form.append(wrap);for(const [key,value] of [["color","#142b43"],["-webkit-text-fill-color","#142b43"],["background-color","#ffffff"],["caret-color","#142b43"],["color-scheme","light"]])input.style.setProperty(key,value,"important");return input};
 if(mode==="delete"){
  sel=field(t.select,el("select",{required:"required"}));sel.append(el("option",{value:""},t.select));
  const opt=()=>api().then(data=>{
   for(const m of (data.members||[])){const l=String(m.email||"");if(!l||m.role==="owner")continue;sel.append(el("option",{value:l},(m.name||l)+" · "+l+" · "+(m.role==="logistic"?"ВЭД":m.role||"")))}
  });
  opt().catch(err=>{status.textContent=err.message});
  login=field(t.confirm,el("input",{required:"required",autocomplete:"off",spellcheck:"false"}));
 }else{
  login=field(t.login,el("input",{required:"required",minlength:"3",maxlength:"60",pattern:"[a-z0-9._-]{3,60}",autocomplete:"off",spellcheck:"false"}));
  name=field(t.name,el("input",{maxlength:"120",autocomplete:"off"}));
  pass=field(t.password,el("input",{type:"password",required:"required",minlength:"12",autocomplete:"new-password"}));
 }
 const status=el("p",{class:"ow-users-result",role:"status","aria-live":"polite"});
 const controls=el("div",{class:"ow-users-dialog-actions"});
 const cancel=el("button",{type:"button",class:"ow-users-secondary"},t.cancel);
 const save=el("button",{type:"submit",class:"ow-users-primary"},mode==="delete"?t.delete:t.save);
 controls.append(cancel,save);form.append(status,controls);bg.append(form);document.body.append(bg);
 const close=()=>bg.remove();cancel.addEventListener("click",close);bg.addEventListener("click",e=>{if(e.target===bg)close()});
 const onEscape=e=>{if(e.key==="Escape"){close();document.removeEventListener("keydown",onEscape)}};document.addEventListener("keydown",onEscape,{once:true});
 form.addEventListener("submit",async e=>{e.preventDefault();status.textContent="";save.disabled=true;save.textContent=t.busy;
  try{
   if(mode==="delete"){const selected=sel.value,typed=login.value.trim().toLowerCase();if(!selected||selected!==typed)throw Error(t.confirm);await api({action:"delete",email:selected,confirmLogin:typed});status.textContent=t.successDelete}
   else{const l=login.value.trim().toLowerCase();if(!/^[a-z0-9._-]{3,60}$/.test(l)||pass.value.length<12)throw Error(t.login+" / "+t.password);await api({action:"add",role,email:l,name:name.value.trim(),password:pass.value});pass.value="";status.textContent=t.successCreate}
   document.dispatchEvent(new Event("ow-users-changed"));setTimeout(close,700);
  }catch(err){status.textContent=t.failed+": "+(err.message||String(err));save.disabled=false;save.textContent=mode==="delete"?t.delete:t.save}
 });
 login.focus();
}

// FQ-CABINET-DIAGNOSTIC: no carrier credentials, no session switch, no business writes.
// The versioned server contract must explicitly advertise transaction rollback.
const diagText={
 ru:{button:"Проверить все кабинеты перевозчиков",title:"Диагностика перевозчиков",note:"Проверка API с правами выбранного перевозчика через Владельца и откатом транзакции. Не является прямым входом по паролю.",unsupported:"Безопасная диагностика ещё не подключена к этому API.",running:"Проверка",done:"Проверено",close:"Закрыть",retry:"Повторить",carrier:"Перевозчик",result:"Результат",orders:"Заявки",bids:"Ставки",shipments:"Перевозки",sl:"SL",PASS:"PASS",FAIL:"Ошибка",RESTRICTED:"Ограничение SL",INCOMPLETE:"Не полностью проверен",WAIT:"Ожидает",RUN:"Выполняется",session:"Сессия",access:"Права",workspace:"Кабинет",request:"Карточка заявки",NOT_APPLICABLE:"Нет подходящей записи",error:"Проверка не завершена",empty:"Нет активных перевозчиков"},
 en:{button:"Check all carrier cabinets",title:"Carrier diagnostics",note:"API checks using each carrier's effective rights under Owner authorization; transactions are rolled back. Not direct password login.",unsupported:"Safe diagnostics are not available on this API.",running:"Checking",done:"Checked",close:"Close",retry:"Retry",carrier:"Carrier",result:"Result",orders:"Requests",bids:"Bids",shipments:"Shipments",sl:"SL",PASS:"PASS",FAIL:"Failure",RESTRICTED:"SL restriction",INCOMPLETE:"Incomplete",WAIT:"Pending",RUN:"Running",session:"Session",access:"Permissions",workspace:"Workspace",request:"Request details",NOT_APPLICABLE:"No eligible record",error:"Check incomplete",empty:"No active carriers"},
 zh:{button:"检查所有承运商工作台",title:"承运商诊断",note:"通过所有者授权检查承运商的实际权限，事务回滚。不是密码登录。",unsupported:"当前 API 不支持安全诊断。",running:"检查中",done:"已检查",close:"关闭",retry:"重试",carrier:"承运商",result:"结果",orders:"订单",bids:"报价",shipments:"运输",sl:"SL",PASS:"通过",FAIL:"失败",RESTRICTED:"SL 限制",INCOMPLETE:"未完全检查",WAIT:"等待",RUN:"进行中",session:"会话",access:"权限",workspace:"工作台",request:"订单详情",NOT_APPLICABLE:"无适用记录",error:"检查未完成",empty:"无活跃承运商"}
};
const diagnosticLocale=()=>diagText[(document.documentElement.lang||"ru").slice(0,2)]||diagText.ru;
function carrierDiagnostic(){
 const t=diagnosticLocale(),bg=el("div",{class:"ow-users-backdrop",role:"presentation"}),dialog=el("section",{class:"ow-users-dialog",role:"dialog","aria-modal":"true","aria-label":t.title,"data-carrier-diagnostic":"1"});
 dialog.style.width="min(760px, 96vw)";
 const status=el("p",{role:"status","aria-live":"polite"}),list=el("div",{"aria-label":t.title});
 const controls=el("div",{class:"ow-users-dialog-actions"}),close=el("button",{type:"button",class:"ow-users-secondary"},t.close),retry=el("button",{type:"button",class:"ow-users-primary"},t.retry);
 controls.append(close,retry);dialog.append(el("h3",{},t.title),el("p",{class:"ow-users-note"},t.note),status,list,controls);bg.append(dialog);document.body.append(bg);
 let active,closed=false;
 const dismiss=()=>{closed=true;active?.abort();document.removeEventListener("keydown",escape);bg.remove();};
 const escape=e=>{if(e.key==="Escape")dismiss();};
 close.addEventListener("click",dismiss);bg.addEventListener("click",e=>{if(e.target===bg)dismiss()});document.addEventListener("keydown",escape);
 const get=async(path,signal)=>{
  const res=await fetch(path,{method:"GET",cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});
  if(!res.ok)throw Error("HTTP "+res.status);
  return res.json();
 };
 const summarize=(row,d)=>{
  const allowed=new Set(["PASS","FAIL","RESTRICTED","INCOMPLETE"]);
  if(d?.diagnosticVersion!==1||d.mode!=="owner-preview-rollback"||d.login!==row.login||!allowed.has(d.status)||!d.checks)throw Error("INVALID_DIAGNOSTIC_RESPONSE");
  if(d.status==="PASS"&&["session","access","workspace","request","shipments"].some(k=>d.checks[k]?.result!=="PASS"))throw Error("INCOMPLETE_DIAGNOSTIC_RESPONSE");
  return d;
 };
 const render=(entry,d)=>{
  entry.result.textContent=t[d.status]||t.FAIL;
  entry.result.dataset.result=d.status;
  entry.detail.replaceChildren();
  const checks=d.checks||{},w=checks.workspace||{},ships=checks.shipments||{};
  const parts=[];
  for(const [k,label] of [["session",t.session],["access",t.access],["workspace",t.workspace],["request",t.request],["shipments",t.shipments]]){
   const c=checks[k];if(c)parts.push(label+": "+(t[c.result]||t.FAIL)+(Number.isInteger(c.status)&&c.status!==200?" (HTTP "+c.status+")":""));
  }
  for(const [label,value] of [[t.orders,w.orders],[t.bids,w.bids],[t.shipments,ships.count],[t.sl,w.score]])if(Number.isInteger(value)&&value>=0)parts.push(label+": "+value+(label===t.sl?"%":""));
  entry.detail.textContent=parts.join(" · ");
 };
 async function run(){
  if(active||closed)return;
  active=new AbortController();const signal=active.signal;retry.disabled=true;list.replaceChildren();status.textContent=t.running+"…";
  try{
   if(window.freightPreviewKey&&sessionStorage.getItem(window.freightPreviewKey))throw Error("OWNER_PREVIEW_ACTIVE");
   const session=await get("/api/session?owner-check=1",signal);
   if(session.role!=="owner"||session.authenticated!==true)throw Error("OWNER_ONLY");
   const catalog=await get("/api/test-cabinets",signal);
   if(catalog.carrierDiagnosticVersion!==1)throw Error(t.unsupported);
   if(!Array.isArray(catalog.users))throw Error("INVALID_CARRIER_CATALOG");
   const rows=catalog.users.filter(u=>u.role==="carrier");
   if(rows.some(u=>typeof u.login!=="string"||!u.login||u.login.startsWith("@role:"))||new Set(rows.map(u=>u.login)).size!==rows.length)throw Error("INVALID_CARRIER_CATALOG");
   if(!rows.length){status.textContent=t.empty;return;}
   const entries=rows.map(row=>{
    const item=el("div",{class:"card","data-diagnostic-carrier":"1"}),head=el("p"),result=el("strong",{"data-result":"WAIT"},t.WAIT),detail=el("p",{class:"small"});
    head.append(el("strong",{},String(row.name||row.login)),document.createTextNode(" — "),result);item.append(head,detail);list.append(item);return {row,result,detail};
   });
   let complete=0,pass=0,failed=0,restricted=0,incomplete=0;
   for(const e of entries){
    if(signal.aborted)break;
    e.result.textContent=t.RUN;e.result.dataset.result="RUN";status.textContent=t.running+" "+(complete+1)+"/"+entries.length;
    try{
     const data=await get("/api/test-cabinets?carrier-diagnostic=1&login="+encodeURIComponent(e.row.login),signal);
     const d=summarize(e.row,data);render(e,d);
     if(d.status==="PASS")pass++;else if(d.status==="RESTRICTED")restricted++;else if(d.status==="INCOMPLETE")incomplete++;else failed++;
    }catch(err){if(signal.aborted)break;failed++;e.result.textContent=t.FAIL;e.result.dataset.result="FAIL";e.detail.textContent=t.error+": "+(err.name==="TimeoutError"?"TIMEOUT":/^HTTP [0-9]+$/.test(err.message)?err.message:"DIAGNOSTIC_FAILED");}
    complete++;
   }
   if(!signal.aborted)status.textContent=t.done+" "+complete+"/"+entries.length+" · "+t.PASS+" "+pass+" · "+t.FAIL+" "+failed+" · "+t.RESTRICTED+" "+restricted+" · "+t.INCOMPLETE+" "+incomplete;
  }catch(err){if(!signal.aborted)status.textContent=err.message===t.unsupported?t.unsupported:t.error+": "+(/^[A-Z_]+$|^HTTP [0-9]+$/.test(err.message)?err.message:"DIAGNOSTIC_FAILED");}
  finally{active=null;retry.disabled=false;}
 }
 retry.addEventListener("click",run);close.focus();void run();
}

function apply(){
 const panel=ownerTeam();if(!panel)return;
 const area=panel.closest('.cabinet-panel[data-section="team"]');
 // React may render the card later. Remove any earlier/floating action sets, retaining one canonical set.
 const sets=[...(area?.querySelectorAll(".ow-users-actions")||[])];
 const canonical=sets.find(node=>node.parentElement===panel);
 for(const node of sets)if(node!==canonical)node.remove();
 if(canonical)return;
 const t=locale(),wrap=el("div",{class:"ow-users-actions","data-ow-users-version":"OW-20261117"});
 const del=el("button",{type:"button",class:"ow-users-action ow-users-delete"},t.remove);del.addEventListener("click",()=>dialog("delete"));wrap.append(del);
 const diagnostic=el("button",{type:"button",class:"ow-users-action","data-owner-carrier-diagnostic":"1"},diagnosticLocale().button);diagnostic.addEventListener("click",carrierDiagnostic);wrap.append(diagnostic);
 const header=panel.querySelector("h1,h2,h3");if(header)header.insertAdjacentElement("afterend",wrap);else panel.prepend(wrap);
 const roleNote=[...panel.querySelectorAll("p.small")].find(p=>(p.textContent||"").includes("Логист / сотрудник ВЭД видит все предложения"));
 if(roleNote)roleNote.textContent="ВЭД: только победившие перевозки, проверка документов перед ПТО, назначенные задачи и чат по заявке; ранние ставки и чужие перевозки недоступны.";

 // Do not show a second native button with the same action, especially Supplier.
 const legacyCreate=/^(?:Создать дизайнера\s*\/\s*контент-менеджера|Create designer\s*\/\s*content manager)$/i;
 for(const btn of panel.querySelectorAll("button")){
  if(wrap.contains(btn))continue;
  const value=(btn.textContent||"").trim();
  if(value===t.supplier||legacyCreate.test(value)){
   btn.classList.add("ow-users-native-duplicate");btn.hidden=true;btn.style.display="none";
  }
 }
 const status=el("p",{role:"status","aria-live":"polite"});
 const retry=el("button",{type:"button",class:"ow-users-action",hidden:"hidden"},t.retry);
 wrap.prepend(status,retry);
 const loadRoles=async()=>{
  status.textContent=t.busy;retry.hidden=true;
  try{
   const {creatableRoles}=await api();
   if(!Array.isArray(creatableRoles)||!creatableRoles.length||new Set(creatableRoles).size!==creatableRoles.length||
      creatableRoles.some(role=>typeof role!=="string"||!/^[a-z][a-z0-9_-]*$/.test(role)))throw Error(t.roleUnavailable);
   for(const role of creatableRoles){
    const label=Object.hasOwn(t,role)?t[role]:role;
    const button=el("button",{type:"button",class:"ow-users-action ow-users-create","data-user-role":role},label);
    button.addEventListener("click",()=>dialog("add",role));wrap.insertBefore(button,del);
   }
   status.remove();retry.remove();
  }catch(err){status.textContent=t.failed+": "+err.message;retry.hidden=false}
 };
 retry.addEventListener("click",loadRoles);void loadRoles();
}
let scheduled=false;
const scan=()=>{if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;apply()})}};
new MutationObserver(scan).observe(document.documentElement,{childList:true,subtree:true});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",scan,{once:true});else scan();
})();
