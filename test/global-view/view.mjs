import { calculateMapDistances } from './distance.mjs?v=438a021ecb1d';
import { modes, placeIndex, routeModel } from './route-model.mjs?v=488c84583238';

const node = (tag, className, text) => {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
};
const icons = { rail: '▤', road: '▰', sea: '⚓', air: '✈', multi: '⇄', unknown: '◇' };
let cities;
const automaticGeocodeAttempts=new Map();
// A reload must not restart the same automatic geocoding operation.
function claimAutomaticGeocode(order,role,now=Date.now(),storage,scope=location.pathname){
  const key='freight:automatic-geocode:v1:'+scope+':'+role+':'+encodeURIComponent(order);
  let persistent=0;
  try{storage=storage??window.sessionStorage;persistent=Number(storage.getItem(key))||0;}catch{}
  const last=Math.max(automaticGeocodeAttempts.get(key)||0,persistent);
  if(last>0&&now>=last&&now-last<=180000)return false;
  automaticGeocodeAttempts.set(key,now);
  try{storage?.setItem(key,String(now));}catch{}
  return true;
}
function loadCities() {
  return cities ??= fetch(new URL('./places.json', import.meta.url)).then(response => {
    if (!response.ok) throw Error('City data unavailable');
    return response.json();
  }).catch(error => {
    cities = null;
    throw error;
  });
}

class GlobalRouteView extends HTMLElement {
  static observedAttributes = ['data-route'];
  #cleanup;
  #languageObserver;

  connectedCallback() { this.#mount();this.#languageObserver=new MutationObserver(()=>this.#mount());this.#languageObserver.observe(document.documentElement,{attributes:true,attributeFilter:["lang"]}); }
  disconnectedCallback() { this.#cleanup?.();this.#languageObserver?.disconnect(); }
  attributeChangedCallback() { if (this.isConnected) this.#mount(); }

  async #mount() {
    this.#cleanup?.();
    const controller = new AbortController();
    const { signal } = controller;
    const instances = {};
    this.#cleanup = () => {
      controller.abort();
      Object.values(instances).forEach(instance => instance.destroy());
    };
    const previousMode = this.dataset.mode ?? '3d';
    const language=/^zh/i.test(document.documentElement.lang)?'zh':/^en/i.test(document.documentElement.lang)?'en':'ru';
    const t=(ru,en,zh)=>({ru,en,zh})[language];
    const numberLocale={ru:'ru-RU',en:'en-US',zh:'zh-CN'}[language];
    const [request, offer, inputTracking, distance, plannedGeocodes] = JSON.parse(this.dataset.route ?? '[{},null]');
    const tracking=Array.isArray(inputTracking)?[...inputTracking].sort((a,b)=>Date.parse(a.observed_at)-Date.parse(b.observed_at)||String(a.recorded_at||'').localeCompare(String(b.recorded_at||''))||String(a.id||'').localeCompare(String(b.id||''))):null;
    const hero = node('div', 'gv-hero');
    const header = node('header', 'gv-header');
    header.append(node('h2', 'gv-title', 'Global View'),
      node('p', 'gv-subtitle', t('Маршрут заявки','Request route','询价路线')));
    const frame = node('div', 'gv-frame');
    const stages = { '3d': node('div', 'gv-stage gv-stage-globe'), '2d': node('div', 'gv-stage gv-stage-map') };
    stages['2d'].hidden = true;
    frame.append(stages['3d'], stages['2d']);
    const message = node('p', 'gv-message', t('Загружаем карту…','Loading map…','正在加载地图…'));
    message.setAttribute('role', 'status');
    frame.append(message);
    const buttons = node('div', 'gv-controls');
    const modesControl = node('div', 'gv-switch');
    modesControl.setAttribute('role', 'group');
    modesControl.setAttribute('aria-label', t('Режим карты','Map mode','地图模式'));
    const globe = node('button', '', '3D');
    const flat = node('button', '', '2D');
    globe.setAttribute('aria-label', t('3D-глобус','3D globe','3D 地球'));
    flat.setAttribute('aria-label', t('2D-карта','2D map','2D 地图'));
    globe.disabled = flat.disabled = true;
    modesControl.append(globe, flat);
    const zoom = node('div', 'gv-zoom');
    const closer = node('button', '', '+');
    const farther = node('button', '', '−');
    const reset = node('button', 'gv-reset', '⌖');
    for (const [button, label] of [[closer, t('Приблизить','Zoom in','放大')], [farther, t('Отдалить','Zoom out','缩小')], [reset, t('К маршруту','Fit route','显示完整路线')]]) {
      button.setAttribute('aria-label', label);
      button.title = label;
    }
    for (const button of [globe, flat, closer, farther, reset]) button.type = 'button';
    zoom.append(closer, farther, reset);
    buttons.append(modesControl, zoom);
    hero.append(header, frame, buttons);
    const info = node('section', 'gv-info');
    this.replaceChildren(hero, info);
    let places = [];
    let lookupFailed = false;
    try { places = await loadCities(); } catch { lookupFailed = true; }
    if (signal.aborted) return;
    // Owner-only request maps have no carrier/winner yet. Geocode their points
    // through the authenticated server rather than requiring manual map markers.
    const serverPoints=new Map();
    {
      const wanted=routeModel(request,offer,()=>null).stops.map(p=>p.label);
      // Always retry unresolved points through the server, even if historical
      // (unresolved) geocode rows are present in the payload.
      const allRecords=[...(plannedGeocodes?.owner||[]),...(plannedGeocodes?.offer||[])];
      const unresolved=wanted.filter(label=>!allRecords.some(p=>
        (p.original_text===label||p.label===label)&&p.status==='resolved'&&
        Number.isFinite(p.lat)&&Number.isFinite(p.lon)));
      if(unresolved.length>0&&wanted.length<=8){
        try{
          const response=await fetch('/api/route-distance',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({action:'geocode_points',addresses:wanted}),signal});
          if(response.ok){
            const payload=await response.json();
            for(const point of payload.points||[]){
              if(point.status==='resolved'&&Number.isFinite(point.lat)&&Number.isFinite(point.lon))
                serverPoints.set(point.label,{lat:point.lat,lng:point.lon,approximate:point.precision==='city',
                  precision:point.precision,confirmed:point.confirmed,provider:point.provider,queryScope:point.queryScope});
            }
          }
        }catch{}
      }
    }
    if(signal.aborted)return;
    const localPlace=placeIndex(places);
    const resolve=(label,role)=>{
      const source=/владелец/.test(role)?plannedGeocodes?.owner:plannedGeocodes?.offer;
      const point=(source||[]).find(p=>p.original_text===label||p.label===label);
      if(point?.status==='resolved'&&Number.isFinite(point.lat)&&Number.isFinite(point.lon))
        return {lat:point.lat,lng:point.lon,approximate:point.precision==='city',precision:point.precision,confirmed:point.confirmed,queryScope:point.queryScope,provider:point.provider,sourceId:point.source_id};
      // Historical unresolved server records must not conceal a verified gazetteer city-center preview.
      // The preview is never a confirmed facility or a valid source for operational VED thresholds.
      const preview=serverPoints.get(label)||localPlace(label);
      return preview?{...preview,approximate:true,precision:'city',confirmed:false}:null;
    };
    const correction=(record,source)=>{
      const canChange=request.viewerRole==='owner'||request.viewerRole==='carrier'&&source!=='owner';
      if(!record?.id||!canChange)return null;
      const details=node('details','gv-geocode-edit'),form=node('form','gv-geocode-form');form.dataset.geoId=record.id;
      details.append(node('summary','','Уточнить геоточку'));form.append(node('small','','Исходный адрес сохраняется; уточнение и подтверждение записываются в аудит.'));
      if(record.candidates?.length){const select=node('select','');select.name='candidateId';select.setAttribute('aria-label','Выберите подтверждённый результат');select.append(new Option('Выберите подтверждённый результат',''));for(const c of record.candidates)select.append(new Option((c.label||c.candidateId)+(c.objectType?' · '+c.objectType:''),c.candidateId));form.append(select);}
      const query=node('input','');query.name='queryText';query.placeholder='Уточнение: страна, город, объект';query.maxLength=350;query.setAttribute('aria-label',query.placeholder);
      const reason=node('input','');reason.name='reason';reason.placeholder='Причина уточнения';reason.setAttribute('aria-label',reason.placeholder);reason.minLength=10;reason.maxLength=700;
      const label=node('label',''),check=node('input','');check.type='checkbox';check.name='confirmed';label.append(check,document.createTextNode(' Подтверждаю уточнение'));
      const save=node('button','','Сохранить уточнение');save.type='submit';const retry=node('button','','Повторить геокодирование');retry.type='button';retry.dataset.geoRetry=record.id;
      form.append(query,reason,label,save,retry);details.append(form);return details;
    };
    this.addEventListener('submit',async event=>{const form=event.target.closest('.gv-geocode-form');if(!form)return;event.preventDefault();const data=Object.fromEntries(new FormData(form));await updatePoint(form,{pointId:form.dataset.geoId,queryText:data.queryText,candidateId:data.candidateId,reason:data.reason,confirmed:data.confirmed==='on'});},{signal});
    this.addEventListener('click',async event=>{const button=event.target.closest('[data-geo-retry]');if(button){event.preventDefault();await updatePoint(button.closest('form'),{pointId:button.dataset.geoRetry});}},{signal});
    async function updatePoint(form,data){const buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);let status=form.querySelector('[role="status"]');if(!status){status=node('p','');status.setAttribute('role','status');form.append(status);}status.textContent='Сохраняем…';try{const r=await fetch('/api/task2',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'geocode_retry',order:request.orderCode,...data})});const result=await r.json();if(!r.ok)throw Error(result.error||'Ошибка геокодирования');status.textContent='Сохранено';window.dispatchEvent(new Event('map-geocodes-changed'));}catch(e){status.textContent=e.message;}finally{buttons.forEach(b=>b.disabled=false);}}
    const route = routeModel(request, offer, resolve);
    // MAP50: owner inputs are geocoded without requiring a manual button or map pin.
    const ownerNeedsResolution=plannedGeocodes&&(!plannedGeocodes.owner?.length||plannedGeocodes.owner.some(p=>p.status!=='resolved'));
    if(ownerNeedsResolution&&['owner','carrier'].includes(request.viewerRole)&&request.orderCode){
      const key=String(request.orderCode);
      if(claimAutomaticGeocode(key,request.viewerRole)){
        fetch('/api/task2',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'geocode_route',order:key}),signal})
          .then(async r=>{if(!r.ok)throw Error('GEOCODE_HTTP_'+r.status);return r.json()})
          .then(()=>{if(!signal.aborted)window.dispatchEvent(new Event('map-geocodes-changed'))})
          .catch(()=>{});
      }
      info.append(node('p','gv-geocode-pending','Географические точки определяются автоматически. Для непроверенных координат маршрут пока предварительный.'));
    }
    this.routeSnapshot=JSON.parse(JSON.stringify(route));
    this.dataset.coordinateSource=plannedGeocodes?'server':'city-preview';
    let trackingHistory = null;
    if (Array.isArray(tracking)) {
      const history = node('section', 'gv-tracking');
      history.append(node('h3', '', t('Сообщения о местонахождении груза','Cargo location reports','货物位置报告')),node('p','',t('Еженедельный отчёт перевозчика, не GPS в реальном времени.','Weekly carrier reports, not live GPS.','承运人每周报告，非实时 GPS。')));
      const list = node('ol', 'gv-stops');
      for (const [index, entry] of tracking.entries()) {
        const latest = index === tracking.length - 1;
        const language=document.documentElement.lang.startsWith('zh')?'zh':document.documentElement.lang.startsWith('en')?'en':'ru';
        const label = (latest ? ({ru:'Последнее местонахождение груза · ',en:'Last reported cargo location · ',zh:'货物最后报告位置 · '})[language] : ({ru:'История · ',en:'History · ',zh:'历史 · '})[language]) + entry.location_text + ' · ' + String(entry.observed_at).slice(0, 10);
        const geo = entry.geocode;
        const located = geo?.status === 'resolved' && Number.isFinite(geo.lat) && Number.isFinite(geo.lon)
          && Math.abs(geo.lat) <= 90 && Math.abs(geo.lon) <= 180;
        const item=node('li','',label+(located?(geo.precision==='city'?t(' · Центр города, приблизительно',' · City center, approximate',' · 城市中心（近似）'):''):' · Нет координат'));const edit=correction({...geo,id:geo?.geoPointId},'tracking');if(edit)item.append(edit);list.append(item);if(latest)hero.append(node('p','gv-current-caption',label+(located?'':t(' · Нет координат',' · No coordinates',' · 无坐标'))));
        if (located) route.markers.push({ lat: geo.lat, lng: geo.lon, label, number: latest ? '●' : '○', endpoint: latest,tracking:true,current:latest,observed_at:entry.observed_at,pointId:entry.id });
      }
      this.routeSnapshot=JSON.parse(JSON.stringify(route));this.dataset.trackingCount=String(tracking.length);this.dataset.latestObservedAt=tracking.at(-1)?.observed_at||'';
      history.append(list);
      trackingHistory = history; // Позиции и факты перевозки показываются под одним маршрутом.
    }
    const mode = modes[route.mode];
    const activities = node('div', 'gv-activities');
    activities.append(node('h3', '', t('Маршрут перевозки','Shipment route','运输路线')));
    const list = node('ol', 'gv-stops');
    for (const [index, stop] of route.stops.entries()) {
      const item = node('li', stop.position ? '' : 'gv-stop-unlocated');
      const detail = node('div', 'gv-stop-detail');
      const status = !stop.position ? 'Нет координат' : stop.position.approximate ? 'Центр города' : stop.position.precision==='facility'?'Объект':stop.position.precision==='address'?'Точный адрес':'Координаты';
      const pointDetails=node('details','gv-point-details');
      const pointTitle=node('summary','gv-point-title',stop.label);
      pointTitle.title=stop.label;
      pointDetails.append(pointTitle,node('small','',stop.role),node('p','gv-full-label',stop.label));
      detail.append(pointDetails);
      const source=/владелец/.test(stop.role)?'owner':'offer',record=plannedGeocodes?.[source]?.find(p=>p.label===stop.label),edit=correction(record,source);if(record?.clarification)pointDetails.append(node('small','',t('Уточнение: ','Clarification: ','澄清：')+record.clarification));if(edit)pointDetails.append(edit);
      item.append(node('span', 'gv-stop-number', String(index + 1)), detail, node('span', 'gv-stop-status', status));
      list.append(item);
    }
    activities.append(list);
    if (trackingHistory) activities.append(trackingHistory);
    if (route.deferred.length) {
      activities.append(node('h4', 'gv-unordered-title', 'Порядок не указан'));
      const unordered = node('ul', 'gv-unordered');
      for (const stop of route.deferred) {
        const status = stop.position ? 'на карте отдельно' : 'нет координат';
        unordered.append(node('li', '', stop.label + ' · ' + stop.role + ' · ' + status));
      }
      activities.append(unordered);
    }
    const summary = node('aside', 'gv-summary');
    const badge = node('span', 'gv-mode', icons[route.mode] + '  ' +
      (route.mode === 'unknown' && route.transport ? route.transport : ({road:t(mode.label,'Road','公路'),rail:t(mode.label,'Rail','铁路'),sea:t(mode.label,'Sea','海运'),air:t(mode.label,'Air','空运'),multi:t(mode.label,'Multimodal','多式联运'),unknown:t(mode.label,'Unspecified','未指定')})[route.mode]));
    const located = [...route.stops, ...route.deferred].filter(stop => stop.position).length;
    const total = route.stops.length + route.deferred.length;
    summary.append(node('h3', '', t('Контроль перевозки','Shipment monitoring','运输监控')), badge,
      node('p', 'gv-coverage', located + ' / ' + total),
      node('p', 'gv-coverage-label', t('Пунктов с координатами','Stops with coordinates','已有坐标的地点')),
      node('p', 'gv-warning', t('На карте показана схема перевозки. Точная трасса и GPS-позиция не подтверждены.','The map shows a schematic route. Exact routing and GPS location are unverified.','地图显示运输路线示意图。实际路线和 GPS 位置尚未确认。')));
    if (route.missingEndpoints) summary.append(node('p', 'gv-warning', 'Укажите адреса погрузки и доставки.'));
    if (located < total) summary.append(node('p', 'gv-warning', 'Недостающие точки уточняет автоматический геопоиск. Ручная установка координат не требуется.'));
    if (route.mode === 'multi') summary.append(node('p', 'gv-warning', 'Вид транспорта на отдельных участках не указан.'));
    if (lookupFailed) summary.append(node('p', 'gv-warning', 'Справочник городов временно недоступен.'));
    const distancePanel = node('section', 'gv-distance');
    distancePanel.setAttribute('aria-live', 'polite');
    const distanceTitle=t('Расстояние перевозки','Shipment distance','运输距离');
    distancePanel.append(node('h3', '', distanceTitle), node('p', '', t('Рассчитываем расстояния…','Calculating distances…','正在计算距离…')));
    summary.append(distancePanel);
    if (Array.isArray(tracking)) {
      const km = value => {
        const number = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
        return Number.isFinite(number) && number >= 0 ? number.toLocaleString(numberLocale) + t(' км',' km',' 公里') : t('не рассчитано','not calculated','未计算');
      };
      distancePanel.replaceChildren(node('h3', '', distanceTitle),
        node('p', '', t('Общий километраж: ','Total distance: ','总里程：') + km(distance?.total)),
        node('p', '', t('Остаток на дату последнего сообщения: ','Remaining at last report: ','最后报告时的剩余里程：') + km(distance?.remaining)));
    }
    else calculateMapDistances(route, { signal }).then(result => {
      if (signal.aborted) return;
      distancePanel.replaceChildren(node('h3', '', distanceTitle));
      const totalText = result.reason==='RAIL_DISTANCE_SOURCE_REQUIRED' ? t('ЖД: не рассчитано — нет подтверждённого источника расстояний по железнодорожной сети','Rail: not calculated — verified railway distance source unavailable','铁路：未计算，缺少经核实的铁路里程来源') : result.totalKm == null ? 'Расстояние пока не рассчитано: координаты уточняются автоматически' :
        result.geodesicMinimum ? 'Предварительный минимум по прямой: ' + result.totalKm.toLocaleString('ru-RU') + ' км (не фактическая длина маршрута)' :
        'Общий километраж: ' + result.totalKm.toLocaleString('ru-RU') + ' км' + (result.estimated ? ' (предварительно, уточняется по данным перевозчика)' : '');
      distancePanel.append(node('p', 'gv-coverage-label', totalText));
      if (result.totalKm == null && result.knownKm > 0) distancePanel.append(node('p', '', 'Подтверждённые участки: ' + result.knownKm.toLocaleString('ru-RU') + ' км'));
      const legList = node('ol', 'gv-distance-legs');
      for (const leg of result.legs) {
        const label = result.geodesicMinimum && leg.km!=null ? 'не менее '+leg.km.toLocaleString('ru-RU')+' км по прямой (не маршрут)' : leg.status === 'calculated' ? leg.km.toLocaleString('ru-RU') + ' км' + (leg.estimated ? ' (по центрам городов)' : '') : ({
          COORDINATES_MISSING: 'нет координат',
          EXACT_ADDRESS_REQUIRED: 'требуется точный адрес',
          LEG_MODES_REQUIRED: 'укажите транспорт каждого участка',
          NETWORK_ROUTER_REQUIRED: 'нет источника расчёта для этого транспорта',
          RAIL_DISTANCE_SOURCE_REQUIRED: t('нет подтверждённого источника ЖД','verified railway source unavailable','缺少经核实的铁路来源'),
          ROUTER_UNAVAILABLE: 'сервис маршрутизации недоступен'
        }[leg.reason] || 'расчёт недоступен');
        legList.append(node('li', '', leg.from + ' → ' + leg.to + ': ' + label));
      }
      distancePanel.append(legList, node('small', '', result.reason==='RAIL_DISTANCE_SOURCE_REQUIRED' ? t('Расстояние по прямой и автодороги не используются для ЖД.','Straight-line and road distances are not used for rail.','铁路不使用直线距离或公路里程。') : result.geodesicMinimum ? 'Минимальная географическая дистанция — только временный ориентир. Реальные километры и маршрут рассчитываются заново после данных о станциях, переходах и транспорте.' : 'Предварительный маршрут по дорожной сети уточняется после добавления станций, промежуточных точек и вида транспорта перевозчиком.'));
    }).catch(() => { if (!signal.aborted) distancePanel.replaceChildren(node('h3', '', distanceTitle), node('p', '', t('Расчёт временно недоступен','Distance calculation temporarily unavailable','距离计算暂不可用'))); });
    if(Array.isArray(tracking)&&route.mode==='rail'&&(distance?.total==null||distance?.remaining==null)){
      distancePanel.append(node('small','',t('ЖД: для отсутствующего километража нужен подтверждённый источник железнодорожных расстояний.','Rail: missing mileage requires a verified railway distance source.','铁路：缺失里程需要经核实的铁路距离来源。')));
    }
    // OSRM — автомобильная сеть; для ЖД/моря/авиа не строим ложный дорожный километраж.
    if(Array.isArray(tracking)&&distance?.total==null&&route.mode==='road'){
      distancePanel.dataset.status='loading';
      calculateMapDistances(route,{signal}).then(result=>{if(signal.aborted)return;distancePanel.dataset.status=result.status;
        const value=result.totalKm??(result.knownKm>0?result.knownKm:null);
        distancePanel.append(node('p','',value==null?t('Дорожная схема: не рассчитано','Road plan: not calculated','公路计划：未计算'):(result.totalKm==null?t('Известные дорожные участки: ','Known road legs: ','已知公路路段：'):t('Дорожная схема: ','Road plan: ','公路计划：'))+value.toLocaleString(numberLocale)+t(' км (ориентировочно)',' km (estimated)',' 公里（估算）')),node('small','','OSRM / OpenStreetMap'+(result.calculatedAt?' · '+result.calculatedAt:'')+t(' · Ориентировочная схема не подтверждает точный остаток и не запускает задачу ВЭД.',' · The estimated plan does not verify the exact remaining distance or trigger foreign-trade review.',' · 估算计划不能确认精确剩余里程，也不会触发外贸审核。')));
      }).catch(()=>{if(!signal.aborted){distancePanel.dataset.status='unavailable';distancePanel.append(node('p','',t('Дорожный сервис временно недоступен','Road service temporarily unavailable','公路服务暂时不可用')));}});
    }
    info.append(activities, summary);

    const loading = {};
    let revision = 0;
    let fallback = false;
    const show = async name => {
      const current = ++revision;
      this.dataset.mode = name;
      for (const [key, stage] of Object.entries(stages)) stage.hidden = key !== name;
      globe.setAttribute('aria-pressed', String(name === '3d'));
      flat.setAttribute('aria-pressed', String(name === '2d'));
      for (const button of [closer, farther, reset]) button.disabled = !instances[name];
      message.hidden = !!instances[name] && !fallback;
      if (instances[name]) {
        instances[name].resize();
        if (fallback) message.textContent = '3D недоступен. Маршрут открыт на 2D-карте.';
        return;
      }
      message.textContent = t('Загружаем карту…','Loading map…','正在加载地图…');
      try {
        loading[name] ??= (async () => {
          const renderer = name === '3d'
            ? (await import('./globe.mjs?v=b045091960ce')).createGlobe
            : (await import('./map.mjs?v=da9add388d2f')).createMap;
          const instance = await renderer(stages[name], route, places);
          if (signal.aborted) instance.destroy();
          else instances[name] = instance;
        })();
        await loading[name];
        if (signal.aborted || current !== revision) return;
        instances[name].resize();
        message.hidden = !fallback;
        if (fallback) message.textContent = '3D недоступен. Маршрут открыт на 2D-карте.';
        for (const button of [closer, farther, reset]) button.disabled = false;
      } catch (error) {
        console.warn(`Global View ${name} initialization failed`, error);
        delete loading[name];
        if (signal.aborted || current !== revision) return;
        if (name === '3d') {
          fallback = true;
          await show('2d');
        } else {
          message.textContent = 'Не удалось загрузить географическую подложку. Нажмите «2D-карта», чтобы повторить.';
        }
      }
    };
    globe.onclick = () => { fallback = false; show('3d'); };
    flat.onclick = () => { fallback = false; show('2d'); };
    closer.onclick = () => instances[this.dataset.mode]?.zoom(1);
    farther.onclick = () => instances[this.dataset.mode]?.zoom(-1);
    reset.onclick = () => instances[this.dataset.mode]?.reset();
    globe.disabled = flat.disabled = false;
    show(previousMode);
  }
}
customElements.define('global-route-view', GlobalRouteView);
