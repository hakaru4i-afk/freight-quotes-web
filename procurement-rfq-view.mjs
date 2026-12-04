// SH88 IM-2026-000255: authenticated procurement RFQs, separate from shipments.
export const rfqPath='/api/procurement-rfq';
const words={
ru:['Запросы предложений','Поставщик','Наименование','Требования','Отправить запрос','Предложение','Ответить','Обновить','Загрузка…','Запросов нет','Не удалось выполнить операцию. Введённые данные сохранены.','Сохранено','Открыт','Получен ответ','Уточните запрос: показана ограниченная выборка.','Выберите поставщика'],
en:['Requests for proposals','Supplier','Title','Requirements','Send request','Proposal','Respond','Refresh','Loading…','No requests','Operation failed. Entered data is retained.','Saved','Open','Answered','Results are limited.','Select supplier'],
zh:['报价请求','供应商','名称','要求','发送请求','报价','回复','刷新','加载中…','暂无请求','操作失败，已保留输入内容。','已保存','待回复','已回复','结果数量有限。','选择供应商']};
export function rfqCommand(role,action,data={}){
 const trim=v=>typeof v==='string'?v.trim():'',uuid=v=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
 if(action==='create'&&['owner','purchasing'].includes(role)){
 const requestId=trim(data.requestId),supplier=trim(data.supplier),title=trim(data.title),requirements=trim(data.requirements);
 if(uuid(requestId)&&supplier&&supplier.length<=320&&title&&title.length<=200&&requirements&&requirements.length<=5000)return {action,requestId,supplier,title,requirements};
 }
 if(action==='respond'&&role==='supplier'){
 const id=trim(data.id),proposal=trim(data.proposal);
 if(uuid(id)&&proposal&&proposal.length<=5000)return {action,id,proposal};
 }
 throw Error('RFQ_INVALID_ACTION');
}
export function mountProcurementRfq(host,{role,lang='ru',fetcher=globalThis.fetch}={}){
 if(!['owner','purchasing','supplier'].includes(role))throw Error('RFQ_ROLE_REQUIRED');
 const w=words[lang.toLowerCase().split('-')[0]]||words.ru,d=host.ownerDocument;
 const el=(tag,value)=>{const n=d.createElement(tag);if(value!==undefined)n.textContent=String(value);return n};
 const root=el('section');root.className='section';root.setAttribute('aria-label',w[0]);
 const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const form=el('form');form.hidden=true;form.className='grid';
 const field=(target,label,control)=>{const wrap=el('label',label+' ');wrap.className='field';wrap.append(control);target.append(wrap)};
 const supplier=el('select');supplier.required=true;field(form,w[1],supplier);
 const title=el('input');title.required=true;title.maxLength=200;field(form,w[2],title);
 const requirements=el('textarea');requirements.required=true;requirements.maxLength=5000;field(form,w[3],requirements);
 const submit=el('button',w[4]);submit.type='submit';submit.className='btn';form.append(submit);
 const refresh=el('button',w[7]);refresh.type='button';refresh.className='btn secondary';
 const list=el('div');root.append(el('h1',w[0]),refresh,status,form,list);host.replaceChildren(root);
 let closed=false,busy=false,canCreate=false,canRespond=false,controller,seq=0,key=crypto.randomUUID();const drafts=new Map();
 const dirty=()=>!!(supplier.value||title.value||requirements.value||[...drafts.values()].some(v=>v.trim()));
 const guard=e=>{if(!closed&&dirty()){e.preventDefault();e.returnValue=''}};
 globalThis.addEventListener?.('beforeunload',guard);
 const say=(message,error=false)=>{if(!closed){status.textContent=message;status.setAttribute('role',error?'alert':'status')}};
 async function json(method,body,signal){
 const r=await fetcher(rfqPath,{method,cache:'no-store',...(signal?{signal}:{}),...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 if(!r.ok)throw Error('RFQ_HTTP_'+r.status);return r.json();
 }
 async function load(keep=false){
 controller?.abort();controller=new AbortController();const current=++seq;if(!keep)say(w[8]);
 try{
 const p=await json('GET',null,controller.signal);if(closed||seq!==current)return;
 if(!Array.isArray(p.rfqs)||!Array.isArray(p.suppliers)||typeof p.can_create!=='boolean'||typeof p.can_respond!=='boolean')throw Error('RFQ_INVALID_PAYLOAD');
 canCreate=p.can_create&&role!=='supplier';canRespond=p.can_respond&&role==='supplier';form.hidden=!canCreate;submit.disabled=busy||!canCreate;
 const previous=supplier.value,placeholder=el('option',w[15]);placeholder.value='';supplier.replaceChildren(placeholder);
 for(const s of p.suppliers){if(typeof s.email!=='string')continue;const option=el('option',s.name||s.email);option.value=s.email;supplier.append(option)}
 if([...supplier.options].some(o=>o.value===previous))supplier.value=previous;
 list.replaceChildren();if(!p.rfqs.length)list.append(el('p',w[9]));
 for(const item of p.rfqs){
 const card=el('article');card.className='card';card.append(el('h2',item.title||'—'),el('p',w[1]+': '+(item.supplier_login||'—')),el('p',w[3]+': '+(item.requirements||'—')),el('p',item.state==='answered'?w[13]:item.state==='open'?w[12]:String(item.state||'—')));
 if(item.state==='answered'){drafts.delete(item.id);card.append(el('p',w[5]+': '+(item.proposal||'—')))}
 if(canRespond&&item.state==='open'){
 const reply=el('form'),proposal=el('textarea');proposal.required=true;proposal.maxLength=5000;proposal.value=drafts.get(item.id)||'';proposal.addEventListener('input',()=>drafts.set(item.id,proposal.value));field(reply,w[5],proposal);
 const send=el('button',w[6]);send.type='submit';send.className='btn';reply.append(send);card.append(reply);
 reply.addEventListener('submit',async e=>{e.preventDefault();if(busy||closed||!canRespond||!reply.reportValidity())return;busy=true;send.disabled=true;submit.disabled=true;refresh.disabled=true;proposal.readOnly=true;say(w[8]);
 try{const p=await json('POST',rfqCommand(role,'respond',{id:item.id,proposal:proposal.value}));if(p.ok!==true)throw Error('RFQ_NOT_SAVED');drafts.delete(item.id);say(w[11]);await load(true)}catch{say(w[10],true)}finally{busy=false;send.disabled=false;submit.disabled=!canCreate;refresh.disabled=false;proposal.readOnly=false}});
 }
 list.append(card);
 }
 if(!keep)say(p.truncated?w[14]:'');
 }catch(e){if(!closed&&seq===current&&e.name!=='AbortError'){canCreate=false;canRespond=false;submit.disabled=true;say(w[10],true)}}
 }
 form.addEventListener('submit',async e=>{e.preventDefault();if(busy||closed||!canCreate||!form.reportValidity())return;
 busy=true;submit.disabled=true;refresh.disabled=true;supplier.disabled=true;title.readOnly=true;requirements.readOnly=true;say(w[8]);
 try{const p=await json('POST',rfqCommand(role,'create',{requestId:key,supplier:supplier.value,title:title.value,requirements:requirements.value}));if(p.ok!==true)throw Error('RFQ_NOT_SAVED');key=crypto.randomUUID();form.reset();say(w[11]);await load(true)}catch{say(w[10],true)}finally{busy=false;submit.disabled=!canCreate;refresh.disabled=false;supplier.disabled=false;title.readOnly=false;requirements.readOnly=false}});
 refresh.addEventListener('click',()=>{if(!busy)void load()});void load();
 return ()=>{closed=true;controller?.abort();globalThis.removeEventListener?.('beforeunload',guard);root.remove()};
}
