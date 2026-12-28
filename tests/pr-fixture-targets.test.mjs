import test from 'node:test';
import assert from 'node:assert/strict';
import {selectFixtureTargets} from '../scripts/release/pr-fixture-targets.mjs';
const sha=c=>c.repeat(40);
const canonical={frontendSha:sha('a'),backendSha:sha('b')};
const isolated={taskIdentity:'GH-FE-467',dispatchDigest:'c'.repeat(64),frontendSha:sha('d'),backendSha:sha('e')};
const repair={revision:sha('f'),files:{'tests/fixture.test.mjs':sha('1')}};
const make=(o={})=>({...{canonical,isolated,isolatedUnchanged:true,current:()=>null,previous:()=>null,isAncestor:()=>true},...o});
test('canonical-only mapped profile preserves prior exact gate',()=>{
 assert.deepEqual(selectFixtureTargets(make({current:(id,scope)=>{assert.equal(scope,'complete-regression');return id===canonical.frontendSha?repair:null;}})),[canonical.frontendSha]);
});
test('new or changed isolated profile uses exact unchanged pre-existing pin; canonical is never skipped if mapped',()=>{
 const current=id=>id===isolated.frontendSha?repair:null,calls=[];
 assert.deepEqual(selectFixtureTargets(make({current,isAncestor:(id,target)=>{calls.push([id,target]);return true;}})),[isolated.frontendSha]);
 assert.deepEqual(calls,[[isolated.frontendSha,'BASE'],[isolated.frontendSha,'HEAD']]);
 assert.deepEqual(selectFixtureTargets(make({current:()=>repair,previous:id=>id===isolated.frontendSha?{...repair,revision:sha('0')}:null})),[canonical.frontendSha,isolated.frontendSha]);
});
test('unchanged isolated profile cannot bypass unmapped canonical gate',()=>{
 assert.throws(()=>selectFixtureTargets(make({current:()=>null})),/NO_APPLICABLE_PR_FIXTURE_PROFILE/);
 assert.throws(()=>selectFixtureTargets(make({current:id=>id===isolated.frontendSha?repair:null,previous:()=>repair})),/NO_APPLICABLE_PR_FIXTURE_PROFILE/);
 assert.deepEqual(selectFixtureTargets(make({current:()=>repair,previous:()=>repair})),[canonical.frontendSha]);
});
test('deny changed pin, missing ancestry, malformed or empty profile and duplicate same-target work',()=>{
 const current=id=>id===isolated.frontendSha?repair:null;
 assert.throws(()=>selectFixtureTargets(make({current,isolatedUnchanged:false})),/PR_ISOLATED_FIXTURE_LOCK_CHANGED/);
 for(const boundary of ['BASE','HEAD'])assert.throws(()=>selectFixtureTargets(make({current,isAncestor:(_id,target)=>target!==boundary})),/ISOLATED_PR_FIXTURE_NOT_ANCESTOR/);
 assert.throws(()=>selectFixtureTargets(make({current:()=>({...repair,files:{}})})),/INVALID_PR_FIXTURE_PROFILE_FILES/);
 assert.throws(()=>selectFixtureTargets(make({current:()=>({...repair,files:{'../wrong':sha('1')}})})),/INVALID_PR_FIXTURE_PROFILE_FILES/);
 assert.deepEqual(selectFixtureTargets(make({isolated:{...isolated,...canonical},current:()=>repair})),[canonical.frontendSha]);
});
test('canonical mapped cannot bypass an added, deleted or altered isolated lock',()=>{
 const current=id=>id===canonical.frontendSha?repair:null;
 for(const pin of [null,isolated,{...isolated,frontendSha:sha('2')}])assert.throws(()=>selectFixtureTargets(make({current,isolated:pin,isolatedUnchanged:false})),/PR_ISOLATED_FIXTURE_LOCK_CHANGED/);
 assert.deepEqual(selectFixtureTargets(make({current,isolated:null,isolatedUnchanged:true})),[canonical.frontendSha]);
});
