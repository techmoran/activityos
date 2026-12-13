import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,writeFileSync,readFileSync,rmSync}from'node:fs';import {tmpdir}from'node:os';import {join}from'node:path';import {spawnSync}from'node:child_process';
const sha='a'.repeat(40);
function execute(overrides={},mode='release'){
 const dir=mkdtempSync(join(tmpdir(),'uat-release-test-')),log=join(dir,'calls.jsonl'),state=join(dir,'state.json');
 const cli=`#!/usr/bin/env node
const fs=require('fs'),path=require('path');const cmd=path.basename(process.argv[1]),args=process.argv.slice(2);fs.appendFileSync(process.env.FAKE_LOG,JSON.stringify({cmd,args})+'\\n');const query=args[args.indexOf('--query')+1],name=args[args.indexOf('-n')+1];
if(cmd==='gh'){
 const target=args[1]??'';
 if(target.endsWith('/environments/uat'))console.log(JSON.stringify({deployment_branch_policy:{custom_branch_policies:true},protection_rules:[{type:'required_reviewers',reviewers:[{reviewer:{login:process.env.FAKE_NO_OWNER==='true'?'someone-else':'techmoran'}},...(process.env.FAKE_EXTRA_REVIEWER==='true'?[{reviewer:{login:'someone-else'}}]:[])]}]}));
 else if(target.endsWith('/deployment-branch-policies'))console.log(JSON.stringify({branch_policies:[{name:process.env.FAKE_BROAD==='true'?'*':'main',type:'branch'}]}));
 else if(target.endsWith('/protection'))console.log(JSON.stringify({enforce_admins:{enabled:true},required_status_checks:{strict:true,contexts:['Tests and types','Secret scan','Infrastructure checks','Linux images and vulnerability scan']},required_pull_request_reviews:{required_approving_review_count:0}}));
 else if(target.includes('/actions/workflows/'))console.log(JSON.stringify({total_count:process.env.FAKE_RED_CI==='true'?0:1}));
 else if(args.includes('--jq'))console.log((process.env.FAKE_STALE==='true'?'b':'a').repeat(40));
 else console.log(JSON.stringify({object:{sha:'a'.repeat(40)}}));
}
else if(cmd==='git')console.log(args[0]==='status'?(process.env.FAKE_DIRTY==='true'?' M unexpected':''):'a'.repeat(40));
else if(args[0]==='account')console.log(JSON.stringify({id:'a19bea86-aa82-4d2f-992f-d8b6f2f046c6'}));
else if(args[0]==='postgres'){
 let count=0;try{count=JSON.parse(fs.readFileSync(process.env.FAKE_STATE)).capabilityCount??0;}catch{}count++;fs.writeFileSync(process.env.FAKE_STATE,JSON.stringify({capabilityCount:count}));
 const restricted=process.env.FAKE_PG_RESTRICTED==='true'||(process.env.FAKE_PG_CHANGES==='true'&&count>1);
 console.log(JSON.stringify([{supportedFeatures:[{name:'OfferRestricted',status:restricted?'Enabled':'Disabled'}],supportedServerVersions:[{name:'17'}],supportedServerEditions:[{name:'Burstable',supportedServerSkus:[{name:'Standard_B1ms'}]}]}]));
}
else if(args[0]==='deployment'&&args[2]==='what-if')console.log(JSON.stringify({status:'Succeeded',changes:process.env.FAKE_MODIFY==='true'?[{changeType:'Modify'}]:[]}));
else if(args[0]==='deployment'&&args[1]==='sub'&&args[2]==='create'){}
else if(args[0]==='deployment'){const i=args.indexOf('--parameters');if(i>=0){const p=JSON.parse(fs.readFileSync(args[i+1].slice(1))).parameters;if(p.releaseRevision)fs.writeFileSync(process.env.FAKE_STATE,JSON.stringify({revision:p.releaseRevision.value}));}}
else if(args[0]==='containerapp'&&args[1]==='list')console.log(JSON.stringify(['existing']));
else if(args[1]==='revision'&&args[2]==='list')console.log(JSON.stringify(['old-revision']));
else if(args[1]==='job'&&args[2]==='start')console.log(JSON.stringify({name:'execution-one'}));
else if(args[1]==='job'&&args[2]==='execution')console.log(process.env.FAKE_FAILED==='true'?'Failed':'Succeeded');
else if(args[1]==='show')console.log(name+'--'+JSON.parse(fs.readFileSync(process.env.FAKE_STATE)).revision);
else if(args[1]==='revision'&&args[2]==='show')console.log('true');
`;
 for(const name of ['az','gh','git'])writeFileSync(join(dir,name),cli,{mode:0o700});
 const env={...process.env,PATH:dir+':'+process.env.PATH,FAKE_LOG:log,FAKE_STATE:state,UAT_DEPLOY_APPROVED:'true',UAT_EXPECTED_COMMIT:sha,UAT_API_IMAGE:'cractivityosuatc405.azurecr.io/activityos-api@sha256:'+'a'.repeat(64),UAT_WEB_IMAGE:'cractivityosuatc405.azurecr.io/activityos-web@sha256:'+'b'.repeat(64),UAT_CLERK_PUBLISHABLE_KEY:'pk_test_independent_fixture',UAT_CLERK_ISSUER:'https://clerk.example.test',UAT_APPROVED_OWNER_EMAILS:'owner@example.test',UAT_TERMS_URL:'https://app.example.test/terms',UAT_TERMS_VERSION:'uat1',UAT_PRIVACY_URL:'https://app.example.test/privacy',UAT_PRIVACY_VERSION:'uat1',...overrides};
 const result=spawnSync(process.execPath,['scripts/azure-uat/deploy.mjs',mode],{env,encoding:'utf8',timeout:20000});
 const calls=readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);let revision;try{revision=JSON.parse(readFileSync(state,'utf8')).revision;}catch{}
 rmSync(dir,{recursive:true,force:true});return{...result,calls,revision};
}
test('stale releases fail before deactivating or deploying anything',()=>{
 const r=execute({FAKE_STALE:'true'});assert.notEqual(r.status,0);assert.ok(r.stderr.includes('Stale'));assert.ok(!r.calls.some(x=>x.args.includes('deactivate')||x.args.includes('create')));
});
test('failed migration never activates or deploys the application release',()=>{
 const r=execute({FAKE_FAILED:'true'});assert.notEqual(r.status,0);assert.ok(!r.calls.some(x=>x.args.includes('activate')));assert.equal(r.calls.filter(x=>x.args[0]==='deployment').length,1);
});
test('successful release quiesces before migration and explicitly activates fresh revisions',()=>{
 const r=execute();assert.equal(r.status,0,r.stderr);const stopped=r.calls.findIndex(x=>x.args.includes('deactivate')),migrated=r.calls.findIndex(x=>x.args[1]==='job'&&x.args[2]==='start'),activated=r.calls.findIndex(x=>x.args.includes('activate'));assert.ok(stopped>=0&&stopped<migrated&&migrated<activated);assert.equal(r.calls.filter(x=>x.args.includes('activate')).length,2);assert.match(r.revision,/^r-a{12}-[a-f0-9]{8}$/);
});
test('same-image retries use distinct new release revisions',()=>{
 const first=execute(),second=execute();assert.equal(first.status,0,first.stderr);assert.equal(second.status,0,second.stderr);assert.notEqual(first.revision,second.revision);
});

test('dirty source is refused before writers are stopped',()=>{const r=execute({FAKE_DIRTY:'true'});assert.notEqual(r.status,0);assert.ok(!r.calls.some(x=>x.args.includes('deactivate')));});

test('foundation refuses broad GitHub environment policies before granting cloud access',()=>{const r=execute({FAKE_BROAD:'true'},'foundation');assert.notEqual(r.status,0);assert.ok(!r.calls.some(x=>x.cmd==='az'&&x.args[0]==='deployment'));});

test('foundation refuses red current-main CI before granting cloud access',()=>{const r=execute({FAKE_RED_CI:'true'},'foundation');assert.notEqual(r.status,0);assert.ok(!r.calls.some(x=>x.cmd==='az'&&x.args[0]==='deployment'));});

// All az/gh/git calls are intercepted by the fake CLI above; no cloud writes.
test('foundation permits the approved sole-owner workflow without a second PR reviewer',()=>{const r=execute({UAT_DATABASE_ADMIN_PASSWORD:'synthetic-admin-password-at-least-32-characters',UAT_BUDGET_EMAIL:'owner@example.test'},'foundation');assert.equal(r.status,0,r.stderr);assert.ok(r.calls.some(x=>x.cmd==='az'&&x.args[0]==='deployment'&&x.args[2]==='create'));});
test('foundation refuses an unrelated deployment approver',()=>{const r=execute({FAKE_NO_OWNER:'true'},'foundation');assert.notEqual(r.status,0);assert.ok(r.stderr.includes('owner-only'));assert.ok(!r.calls.some(x=>x.cmd==='az'&&x.args[0]==='deployment'));});
test('foundation refuses an additional deployment approver',()=>{const r=execute({FAKE_EXTRA_REVIEWER:'true'},'foundation');assert.notEqual(r.status,0);assert.ok(r.stderr.includes('owner-only'));assert.ok(!r.calls.some(x=>x.cmd==='az'&&x.args[0]==='deployment'));});

const databaseInputs={UAT_DATABASE_ADMIN_PASSWORD:'synthetic-admin-password-at-least-32-characters'};
test('database deployment checks West US3 availability both before preview and immediately before creating',()=>{const r=execute(databaseInputs,'database');assert.equal(r.status,0,r.stderr);const probes=r.calls.map((c,i)=>c.cmd==='az'&&c.args[0]==='postgres'?i:-1).filter(i=>i>=0);const preview=r.calls.findIndex(c=>c.args.includes('what-if')),create=r.calls.findIndex(c=>c.args.includes('create'));assert.equal(probes.length,2);assert.ok(probes[0]<preview&&preview<probes[1]&&probes[1]<create);assert.ok(r.calls.filter(c=>c.args[0]==='postgres').every(c=>c.args.includes('westus3')));});
test('database restriction stops before any resource preview or creation',()=>{const r=execute({...databaseInputs,FAKE_PG_RESTRICTED:'true'},'database');assert.notEqual(r.status,0);assert.ok(!r.calls.some(c=>c.args[0]==='deployment'));});
test('a restriction introduced after preview still stops resource creation',()=>{const r=execute({...databaseInputs,FAKE_PG_CHANGES:'true'},'database');assert.notEqual(r.status,0);assert.ok(r.calls.some(c=>c.args.includes('what-if')));assert.ok(!r.calls.some(c=>c.args.includes('create')));});
test('additive database deployment refuses modification of existing infrastructure',()=>{const r=execute({...databaseInputs,FAKE_MODIFY:'true'},'database');assert.notEqual(r.status,0);assert.ok(r.stderr.includes('additive only'));assert.ok(!r.calls.some(c=>c.args.includes('create')));});
