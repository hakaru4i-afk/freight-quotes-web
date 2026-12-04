import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {outputs,validate,sourceSignatures,sourceReviewPlan,assertSourcesCurrent} from '../scripts/build-process-maps.mjs';
const current=JSON.parse(readFileSync('test/business-process-model.json','utf8'));
const clone=()=>structuredClone(current);
function extended(){
 const m=clone();
 m.roles.new_department='Новый отдел';
 m.processes.push({id:'P99',title:'Новый процесс',overviewRole:'new_department',logicStatus:'APPROVAL_REQUIRED',technicalStatus:'PARTIAL',agreed:'Проверяемая модель',actual:'Черновик',optimal:'После проверки',exceptions:'Нет разрешения',risks:'Права доступа',verification:'Целевые тесты',nodes:[{id:'P99-1',role:'new_department',title:'Начало',status:'draft',detail:'Только схема'},{id:'P99-2',role:'owner',title:'Проверка',status:'draft',detail:'Без выдачи прав'}]});
 m.overview.push(['P09','P99','Новый процесс']);
 return m;
}
test('current model keeps exact generated artifacts and reviewed source gate',()=>{
 assertSourcesCurrent(current);
 for(const [path,content] of outputs(current))assert.equal(readFileSync(path,'utf8'),content,path);
});
test('new department and process produce every diagram without changing the generator or authorization',()=>{
 const m=extended(), files=outputs(m);
 assert.equal(m.releaseStatus,'RELEASE_BLOCKED');
 assert.ok(files.has('test/processes/P99.svg'));
 assert.ok(files.has('test/processes/cabinet-new_department.svg'));
 assert.match(files.get('test/business-process-current.drawio'),/name="Кабинет Новый отдел"/);
 assert.match(files.get('test/business-process-current.drawio'),/name="Новый процесс"/);
 assert.match(files.get('test/processes/overview.mmd'),/P09 -->\|Новый процесс\| P99/);
 assert.match(files.get('test/process-map.html'),/data-roles="new_department owner"/);
});
test('unknown roles, missing established processes, invalid links and unbound sources fail closed',()=>{
 let m=extended();m.processes.at(-1).nodes[0].alsoRoles=['unknown'];assert.throws(()=>validate(m),/Unknown role/);
 m=extended();m.processes=m.processes.filter(p=>p.id!=='P01');assert.throws(()=>validate(m),/Missing established process/);
 m=extended();m.overview.push(['P99','P100','invalid']);assert.throws(()=>validate(m),/Invalid overview edge/);
 m=extended();m.registeredSources={'test/new.mjs':['P100']};assert.throws(()=>validate(m),/Unknown process/);
 m=extended();m.registeredSources={'test/../outside.mjs':['P99']};assert.throws(()=>validate(m),/Invalid registered source/);
});
test('review plan distinguishes new, changed and removed modules without silently accepting them',()=>{
 const m=extended(), next={...m.reviewedSourceSignatures};
 const [changed,removed]=Object.keys(next);next[changed]='changed';delete next[removed];next['test/new.mjs']='new';
 let plan=sourceReviewPlan(m,next);
 assert.deepEqual(plan.added,['test/new.mjs']);assert.deepEqual(plan.changed,[changed]);assert.deepEqual(plan.removed,[removed]);assert.deepEqual(plan.unregistered,['test/new.mjs']);
 m.registeredSources={'test/new.mjs':['P99']};
 assert.deepEqual(sourceReviewPlan(m,next).unregistered,[]);
 assert.throws(()=>assertSourcesCurrent(m),/ENOENT/);
});
test('a registered local module is included in the checksum inventory',()=>{
 const m=clone();m.registeredSources={'test/role-report-charts.mjs':['P09']};
 assert.match(sourceSignatures(m)['test/role-report-charts.mjs'],/^[a-f0-9]{64}$/);
});


test('generated process maps honor explicit editor transitions instead of inventing sequential edges',()=>{
 const m=extended(),p=m.processes.at(-1);
 p.edges=[{from:'P99-2',to:'P99-1',condition:'Вернуть на уточнение'}];
 let files=outputs(m);
 assert.match(files.get('test/processes/P99.svg'),/Вернуть на уточнение/);
 assert.doesNotMatch(files.get('test/processes/P99.svg'),/Условия шага выполнены/);
 assert.match(files.get('test/business-process-current.drawio'),/source="P99-2" target="P99-1"/);
 p.edges=[];files=outputs(m);assert.doesNotMatch(files.get('test/processes/P99.svg'),/marker-end=/);
 p.edges=[{from:'P99-2',to:'P99-unknown',condition:'invalid'}];assert.throws(()=>validate(m),/Invalid process edge/);
 p.edges=null;assert.throws(()=>validate(m),/Invalid process edge list/);
});
