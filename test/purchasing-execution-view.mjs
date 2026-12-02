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
