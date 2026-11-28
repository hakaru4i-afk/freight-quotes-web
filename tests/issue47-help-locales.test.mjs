import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('test/task2-guidance.js','utf8');
const data={};
vm.runInNewContext(source.slice(source.indexOf('const hints='),source.indexOf('const helpLanguage='))+';this.hints=hints;this.faq=helpQuestions;',data);
const context={window:{}};
vm.runInNewContext(fs.readFileSync('test/task2-help-i18n.js','utf8'),context);
test('every Task2 field-help category and FAQ entry has an English and Chinese translation',()=>{
 for(const language of ['en','zh']){
  const locale=context.window.task2HelpLocales[language];
  assert.equal(locale.hints.length,data.hints.length);
  assert.equal(locale.faq.length,data.faq.length);
  for(const hint of locale.hints)assert.ok(typeof hint==='string'&&hint.length>10);
  for(const item of locale.faq){assert.equal(item.length,2);assert.ok(item[0].length>5&&item[1].length>30);}
 }
});
test('help updates on language changes and customer values stay out of static translation',()=>{
 assert.ok(source.includes('attributeFilter:["lang"]'));
 assert.ok(source.includes('locale?.faq||helpQuestions'));
 const i18n=fs.readFileSync('test/task2-i18n.js','utf8');
 assert.ok(i18n.includes('.t2-readonly strong,.t2-chat,.t2-item span'));
});
test('an unmatched login field stays untouched before localized help is loaded',()=>{
 const input={type:'text',title:'Login',value:'Customer value'},known={type:'text',title:'',value:'C26-001'},icons=[];
 const label=(text,field)=>({textContent:text,dataset:{},closest:()=>null,querySelector:s=>s==='input,textarea,select'?field:null,append:icon=>icons.push(icon)});
 const unknown=label('Логин',input),order=label('Номер заказа',known),scope={window:{},document:{documentElement:{lang:'ru'},querySelectorAll:()=>[unknown,order],createElement:()=>({})}};
 vm.runInNewContext(source.slice(source.indexOf('const hints='),source.indexOf('function faq()'))+';this.runGuidance=guidance;',scope);
 assert.doesNotThrow(()=>scope.runGuidance());assert.equal(input.title,'Login');assert.equal(input.value,'Customer value');assert.equal(unknown.dataset.task2Explained,undefined);
 assert.match(known.title,/Номер заказа компании/);assert.equal(icons.length,1);
 scope.window.task2HelpLocales=context.window.task2HelpLocales;scope.document.documentElement.lang='en';scope.runGuidance();
 assert.equal(input.title,'Login');assert.equal(known.title,context.window.task2HelpLocales.en.hints[Number(order.dataset.task2HintIndex)]);
});

test('BE#39: the actual root and test Incoterms selectors preserve all eleven codes and RU/EN/ZH display labels',()=>{
 const codes=['EXW','FCA','CPT','CIP','DAP','DPU','DDP','FAS','FOB','CFR','CIF'];
 for(const path of ['app.js','test/app.js']){
  const app=fs.readFileSync(path,'utf8').replace(/\\u([0-9a-f]{4})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
  const start=app.indexOf('m0=["EXW"'),end=app.indexOf(';function ef',start);
  assert.ok(start>=0&&end>start,path);
  const vars={};
  vm.runInNewContext('var '+app.slice(start,end)+';this.codes=m0;this.labels=f0;',vars);
  assert.deepEqual(Array.from(vars.codes),codes,path);
  for(const code of codes){
   const label=vars.labels[code];
   assert.ok(label.startsWith(code+' — ')&&/[А-Яа-я]/.test(label),code);
   const needle=JSON.stringify(label)+':[';
   const at=app.indexOf(needle);
   assert.ok(at>=0,'Missing localization for '+code+' in '+path);
   const pair=JSON.parse(app.slice(at+needle.length-1,app.indexOf(']',at+needle.length)+1));
   assert.equal(pair.length,2);
   assert.ok(pair[0].startsWith(code+' — ')&&pair[1].startsWith(code+' — ')&&/[\u3400-\u9fff]/.test(pair[1]),code);
  }
  assert.ok(app.includes('m0.map(S=>r("option",{value:S,children:f0[S]},S))'),path);
  assert.ok(app.includes('r("option",{value:"",children:"Не указаны"})'),path);
 }
});
test('BE#40: request document UI has one upload picker with automatic selection handler, status, retry and deletion',()=>{
 for(const path of ['app.js','test/app.js']){
  const app=fs.readFileSync(path,'utf8').replace(/\\u([0-9a-f]{4})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
  const start=app.indexOf('className:"section request-documents"'),end=app.indexOf('function g0(',start);
  assert.ok(start>=0&&end>start,path);
  const ui=app.slice(start,end);
  assert.equal((ui.match(/type:"file"/g)||[]).length,1,path);
  assert.ok(ui.includes('type:"file",multiple:!0,hidden:!0,disabled:u,onChange:E'),path);
  assert.equal((ui.match(/D\.current\?\.click\(\)/g)||[]).length,1,path);
  for(const part of ['Загрузить документы','До 10 файлов за раз','Повторить загрузку','Ошибка загрузки','Удалить документ','/api/documents/file?id='])
   assert.ok(ui.includes(part),path+': '+part);
 }
});
test('SEO public entry retains one heading, description and accessible no-JavaScript fallback',()=>{
 const html=fs.readFileSync('index.html','utf8');
 assert.equal((html.match(/<h1\b/gi)||[]).length,1);
 assert.match(html,/<meta name="description" content="[^"]{20,}"/);
 assert.match(html,/<noscript>[\s\S]*?<p role="alert">[\s\S]*?<\/noscript>/);
});
