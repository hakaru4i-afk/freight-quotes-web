// SH88 PROC-02: independent read-only purchasing view; mount only inside the purchasing cabinet.
const words={
 ru:{title:'Исполнение перевозок',order:'Номер заказа',bitrix:'Номер задачи Битрикс',search:'Найти',reset:'Сбросить',loading:'Загрузка…',empty:'Перевозки не найдены',error:'Не удалось загрузить перевозки',limit:'Показана ограниченная выборка. Уточните фильтры.',read:'Только просмотр',carrier:'Перевозчик',route:'Маршрут',status:'Статус',location:'Местоположение',eta:'Плановое прибытие'},
 en:{title:'Shipment execution',order:'Order number',bitrix:'Bitrix task number',search:'Search',reset:'Reset',loading:'Loading…',empty:'No shipments found',error:'Unable to load shipments',limit:'Results are limited. Refine the filters.',read:'Read only',carrier:'Carrier',route:'Route',status:'Status',location:'Current location',eta:'ETA'},
 zh:{title:'运输执行',order:'订单号',bitrix:'Bitrix 任务编号',search:'搜索',reset:'重置',loading:'加载中…',empty:'未找到运输记录',error:'无法加载运输记录',limit:'结果数量有限，请缩小筛选范围。',read:'仅查看',carrier:'承运人',route:'路线',status:'状态',location:'当前位置',eta:'预计到达'}
};
const stages={awaiting_loading:['Ожидает загрузки','Awaiting loading','等待装货'],en_route:['В пути','In transit','运输中'],customs:['Таможня','Customs','清关'],warehouse:['Склад','Warehouse','仓库'],arrived:['Прибыл','Arrived','已到达'],completed:['Завершена','Completed','已完成'],delivery_pending:['Ожидает подтверждения','Awaiting confirmation','等待确认'],annulled:['Аннулирована','Annulled','已取消'],failed:['Срыв','Failed','运输失败']};
export function purchasingExecutionPath(order='',bitrix=''){
 const q=new URLSearchParams();if(order.trim())q.set('order',order.trim());if(bitrix.trim())q.set('bitrix',bitrix.trim());return '/api/purchasing-execution'+(q.size?'?'+q:'');
}
export function mountPurchasingExecution(host,{role,fetcher=globalThis.fetch,lang='ru'}={}){
 if(role!=='purchasing')throw Error('PURCHASING_CABINET_REQUIRED');
 lang=lang.split('-')[0];const w=words[lang]||words.ru,li=['ru','en','zh'].indexOf(lang);const d=host.ownerDocument;
 function el(tag,value){const n=d.createElement(tag);if(value!==undefined)n.textContent=String(value);return n}
 const root=el('section');root.className='section';root.setAttribute('aria-label',w.title);const heading=el('h1',w.title),note=el('p',w.read),form=el('form'),status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 function field(label,max){const wrap=el('label',label+' '),input=el('input');input.maxLength=max;wrap.append(input);form.append(wrap);return input}
 const order=field(w.order,100),bitrix=field(w.bitrix,20);bitrix.inputMode='numeric';bitrix.pattern='[0-9]*';const search=el('button',w.search),reset=el('button',w.reset);search.type='submit';reset.type='button';form.append(search,reset);
 const results=el('div');root.append(heading,note,form,status,results);host.replaceChildren(root);
 let controller,closed=false,sequence=0;
 async function load(){
  controller?.abort();controller=new AbortController();const token=++sequence;status.textContent=w.loading;results.replaceChildren();
  try{
   const response=await fetcher(purchasingExecutionPath(order.value,bitrix.value),{method:'GET',signal:controller.signal,cache:'no-store'});
   if(!response.ok)throw Error('READ_FAILED');const payload=await response.json();if(closed||token!==sequence)return;
   if(payload.read_only!==true||!Array.isArray(payload.items))throw Error('INVALID_PAYLOAD');
   status.textContent=payload.truncated?w.limit:payload.items.length?'':w.empty;
   for(const item of payload.items){
    if(item.read_only!==true)continue;
    const article=el('article');article.className='card';article.append(el('h2',item.order_code||'—'));
    const dl=el('dl');const fields=[[w.bitrix,(item.bitrix_tasks||[]).join(', ')],[w.carrier,item.carrier_name],[w.route,[item.origin,item.destination].filter(Boolean).join(' → ')],[w.status,stages[item.cargo_status]?.[Math.max(0,li)]||item.cargo_status],[w.location,item.current_location],[w.eta,item.eta]];
    for(const [label,value] of fields)dl.append(el('dt',label),el('dd',value||'—'));article.append(dl);results.append(article);
   }
  }catch(e){if(!closed&&token===sequence&&e.name!=='AbortError')status.textContent=w.error}
 }
 form.addEventListener('submit',e=>{e.preventDefault();if(form.reportValidity())void load()});
 reset.addEventListener('click',()=>{order.value='';bitrix.value='';void load()});
 void load();
 return ()=>{closed=true;controller?.abort();root.remove()};
}

/* PROC-01: assign an actual supplier order, not a quotation request.
 * Server owns authorization; never switch to the unrestricted Owner endpoint. */
const assignmentWords={
 ru:{title:'Задания поставщикам',order:'Номер заказа',supplier:'Поставщик',file:'Подписанная проформа (один файл, до 20 МБ)',assign:'Назначить',refresh:'Обновить',choose:'Выберите поставщика',loading:'Загрузка…',empty:'Назначений нет',error:'Не удалось выполнить операцию. Данные формы сохранены.',saved:'Задание назначено',details:'Открыть',documents:'Документы',download:'Скачать',state:'Статус',date:'Дата готовности',limited:'Показана ограниченная выборка',readonly:'Назначение недоступно для текущего профиля',retry:'Повторите отправку того же задания вручную.',invalid:'Проверьте файл и поля формы.'},
 en:{title:'Supplier assignments',order:'Order number',supplier:'Supplier',file:'Signed proforma (one file, up to 20 MB)',assign:'Assign',refresh:'Refresh',choose:'Select supplier',loading:'Loading…',empty:'No assignments',error:'Operation failed. Form data is retained.',saved:'Assignment created',details:'Open',documents:'Documents',download:'Download',state:'Status',date:'Ready date',limited:'Results are limited',readonly:'Assignment is not available for this profile',retry:'Retry the same assignment manually.',invalid:'Check the file and form fields.'},
 zh:{title:'供应商任务',order:'订单号',supplier:'供应商',file:'已签署形式发票（单个文件，最多20 MB）',assign:'分配',refresh:'刷新',choose:'选择供应商',loading:'加载中…',empty:'暂无任务',error:'操作失败。表单数据已保留。',saved:'已分配任务',details:'打开',documents:'文件',download:'下载',state:'状态',date:'备货日期',limited:'结果数量有限',readonly:'当前权限无法分配任务',retry:'请手动重试同一任务。',invalid:'请检查文件与表单字段。'}
};
const assignmentStates={assigned:['Назначено','Assigned','已分配'],in_progress:['В работе','In progress','进行中'],completed:['Завершено','Completed','已完成'],cancelled:['Аннулировано','Cancelled','已取消'],deleted:['Удалено','Deleted','已删除']};
export const purchasingAssignmentPath=(key='',id='')=>'/api/purchasing-supplier-orders'+(key&&id?'?'+new URLSearchParams({[key]:id}):'');
export function purchasingAssignmentForm({order,supplier,requestId,file}){
 if(!String(order||'').trim()||String(order).trim().length>100||!supplier||!requestId||!file?.size||file.size>20*1024*1024||!/\.(pdf|docx?|xlsx?|csv|txt|zip|rar|7z|jpe?g|png|webp|heic|heif)$/i.test(file.name))throw Error('INVALID_ASSIGNMENT');
 const data=new FormData();for(const [k,v] of Object.entries({action:'create',order:String(order).trim(),supplier,requestId}))data.set(k,v);
 data.set('file',file);return data;
}
export function mountPurchasingAssignments(host,{role,fetcher=globalThis.fetch,lang='ru'}={}){
 if(role!=='purchasing')throw Error('PURCHASING_CABINET_REQUIRED');
 lang=lang.split('-')[0];const w=assignmentWords[lang]||assignmentWords.ru,li=Math.max(0,['ru','en','zh'].indexOf(lang)),d=host.ownerDocument;
 const el=(tag,value)=>{const n=d.createElement(tag);if(value!==undefined)n.textContent=String(value);return n};
 const root=el('section');root.className='section';root.setAttribute('aria-label',w.title);
 const message=el('p');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
 const form=el('form');form.className='grid';form.hidden=true;
 const field=(label,control)=>{const n=el('label',label+' ');n.className='field';n.append(control);form.append(n)};
 const order=el('input');order.required=true;order.maxLength=100;field(w.order,order);
 const supplier=el('select');supplier.required=true;field(w.supplier,supplier);
 const file=el('input');file.type='file';file.required=true;file.accept='.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip,.rar,.7z,.jpg,.jpeg,.png,.webp,.heic,.heif';field(w.file,file);
 const submit=el('button',w.assign);submit.type='submit';submit.className='btn';form.append(submit);
 const refresh=el('button',w.refresh);refresh.type='button';refresh.className='btn secondary';
 const results=el('div'),detail=el('section');root.append(el('h1',w.title),refresh,message,form,results,detail);host.replaceChildren(root);
 let closed=false,busy=false,canAssign=false,requestId=crypto.randomUUID(),listSeq=0,detailSeq=0,listAbort,detailAbort,readError=false;
 const status=(state)=>assignmentStates[state]?.[li]||state||'—';
 const say=(text,error=false)=>{if(!closed){message.textContent=text;message.setAttribute('role',error?'alert':'status')}};
 const dirty=()=>!!(order.value||supplier.value||file.files?.length);
 const guard=e=>{if(!closed&&dirty()){e.preventDefault();e.returnValue=''}};
 globalThis.addEventListener?.('beforeunload',guard);
 async function json(url,options={}){const r=await fetcher(url,{cache:'no-store',...options});if(!r.ok)throw Error('HTTP '+r.status);return r.json()}
 async function download(id,name){
  try{const r=await fetcher(purchasingAssignmentPath('file',id),{method:'GET',cache:'no-store'});if(!r.ok)throw Error('READ_FAILED');const blob=await r.blob();if(closed)return;const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=String(name||'document').replace(/[\\/\x00-\x1f]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch{say(w.error,true)}
 }
 async function open(id){
  detailAbort?.abort();detailAbort=new AbortController();const seq=++detailSeq;detail.replaceChildren();say(w.loading);
  try{const data=await json(purchasingAssignmentPath('id',id),{method:'GET',signal:detailAbort.signal});if(closed||seq!==detailSeq)return;const a=data.assignment;if(!a||String(a.id)!==String(id)||!Array.isArray(data.files))throw Error('INVALID_ASSIGNMENT');
   detail.append(el('h2',a.order_code),el('p',w.supplier+': '+a.supplier_login),el('p',w.state+': '+status(a.state)),el('p',w.date+': '+(a.ready_date||'—')),el('h3',w.documents));
   for(const f of data.files){const button=el('button',w.download+' · '+String(f.name||'document'));button.type='button';button.className='btn secondary';button.addEventListener('click',()=>void download(f.id,f.name));detail.append(button)}say('');
  }catch(e){if(!closed&&seq===detailSeq&&e.name!=='AbortError')say(w.error,true)}
 }
 async function load({keepMessage=false}={}){
  listAbort?.abort();listAbort=new AbortController();const seq=++listSeq;if(!keepMessage)say(w.loading);
  try{const data=await json(purchasingAssignmentPath(),{method:'GET',signal:listAbort.signal});if(closed||seq!==listSeq)return;
   if(!Array.isArray(data.assignments)||!Array.isArray(data.suppliers)||typeof data.can_assign!=='boolean')throw Error('INVALID_PAYLOAD');
   canAssign=data.can_assign;readError=false;form.hidden=!canAssign;submit.disabled=busy||!canAssign;
   const previous=supplier.value,placeholder=el('option',w.choose);placeholder.value='';supplier.replaceChildren(placeholder);
   for(const s of data.suppliers){if(typeof s.email!=='string')continue;const option=el('option',s.name||s.email);option.value=s.email;supplier.append(option)}
   if([...supplier.options].some(o=>o.value===previous))supplier.value=previous;
   results.replaceChildren();for(const a of data.assignments){const article=el('article');article.className='card';const button=el('button',w.details);button.type='button';button.className='btn secondary';button.addEventListener('click',()=>void open(a.id));article.append(el('h2',a.order_code),el('p',w.supplier+': '+a.supplier_login),el('p',w.state+': '+status(a.state)),button);results.append(article)}
   if(!data.assignments.length)results.append(el('p',w.empty));if(!keepMessage)say(data.truncated?w.limited:canAssign?'':w.readonly);
  }catch(e){if(!closed&&seq===listSeq&&e.name!=='AbortError'){readError=true;canAssign=false;submit.disabled=true;results.replaceChildren();detail.replaceChildren();say(w.error,true)}}
 }
 refresh.addEventListener('click',()=>{if(!busy)void load()});
 form.addEventListener('submit',async e=>{e.preventDefault();if(busy||readError||!canAssign||!form.reportValidity())return;let body;try{body=purchasingAssignmentForm({order:order.value,supplier:supplier.value,requestId,file:file.files[0]})}catch{say(w.invalid,true);return}
  busy=true;for(const control of [order,supplier,file,submit,refresh])control.disabled=true;
  try{const data=await json(purchasingAssignmentPath(),{method:'POST',body});if(closed)return;if(data.ok!==true||!data.id)throw Error('ASSIGNMENT_NOT_CONFIRMED');
   form.reset();requestId=crypto.randomUUID();say(w.saved);await load({keepMessage:true});
  }catch{say(w.error+' '+w.retry,true)}finally{busy=false;if(!closed){for(const control of [order,supplier,file,refresh])control.disabled=false;submit.disabled=!canAssign||readError}}
 });
 void load();return()=>{closed=true;listAbort?.abort();detailAbort?.abort();globalThis.removeEventListener?.('beforeunload',guard);root.remove()};
}
