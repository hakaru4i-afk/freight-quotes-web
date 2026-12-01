import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../test/global-view/view.mjs',import.meta.url),'utf8');
const root=readFileSync(new URL('../global-view/view.mjs',import.meta.url),'utf8');
const start=source.indexOf('const automaticGeocodeAttempts=new Map();'),end=source.indexOf('function loadCities()',start);
assert.ok(start>=0&&end>start);
const claim=()=>new Function(source.slice(start,end)+';return claimAutomaticGeocode;')();
const fakeStorage=()=>{const map=new Map();return{getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)}};
test('reload does not repeat automatic geocoding during existing cooldown',()=>{
 const storage=fakeStorage();
 assert.equal(claim()('QA-1','carrier',1000000,storage,'/test/'),true);
 assert.equal(claim()('QA-1','carrier',1001000,storage,'/test/'),false);
 assert.equal(claim()('QA-1','carrier',1180001,storage,'/test/'),true);
});
test('distinct shipments, roles and environments are not suppressed',()=>{
 const storage=fakeStorage(),fn=claim();
 for(const args of [['QA-1','carrier','/test/'],['QA-2','carrier','/test/'],['QA-1','owner','/test/'],['QA-1','carrier','/']])assert.equal(fn(args[0],args[1],1000000,storage,args[2]),true);
});
test('unavailable storage preserves original in-memory cooldown and explicit retry remains separate',()=>{
 const storage={getItem(){throw Error('disabled')},setItem(){throw Error('disabled')}},fn=claim();
 assert.equal(fn('QA-1','carrier',1000000,storage,'/test/'),true);
 assert.equal(fn('QA-1','carrier',1001000,storage,'/test/'),false);
 assert.match(source,/action:'geocode_retry'/);
 assert.equal(root,source);
});
