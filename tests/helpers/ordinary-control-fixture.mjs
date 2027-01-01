// CLI fixtures simulate the *reviewed control checkout*, independently of the
// candidate checkout. Never weaken frontendPlan's real immutable Git read.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
export function ordinaryControlFixture(directory,lock){
 const git=(...args)=>execFileSync('git',['-C',directory,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 writeFileSync(join(directory,'release-lock.json'),JSON.stringify(lock));
 git('init','-q');git('add','release-lock.json');
 git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Exact synthetic control lock');
 return git('rev-parse','HEAD');
}
