import {test} from 'node:test';import assert from 'node:assert/strict';
import {assertUatDatabase,assertPrivateHost,assertImage,connection,DATABASE_HOST} from './guards.mjs';
const good=connection('activityos_runtime','synthetic-only');
test('accepts only exact UAT DB and strict TLS',()=>{
 assert.equal(assertUatDatabase(good,{ACTIVITYOS_ENVIRONMENT:'uat'}).hostname,DATABASE_HOST);
 for(const value of [good.replace(DATABASE_HOST,'localhost'),good.replace('activityos_pilot','activityos'),good.replace('sslaccept=strict','sslaccept=accept_invalid_certs'),good.replace('sslmode=require','sslmode=disable')])assert.throws(()=>assertUatDatabase(value,{ACTIVITYOS_ENVIRONMENT:'uat'}));
 assert.throws(()=>assertUatDatabase(good,{}));
});
test('requires private DNS in the expected subnet and rejects mixed/public answers',async()=>{
 await assertPrivateHost(DATABASE_HOST,1,async()=>[{address:'10.85.1.4'}]);
 for(const answers of [[],[{address:'8.8.8.8'}],[{address:'10.85.1.4'},{address:'8.8.8.8'}],[{address:'10.84.2.4'}],[{address:'10.84.1.4'}],[{address:'10.85.1.40'}]])await assert.rejects(assertPrivateHost(DATABASE_HOST,1,async()=>answers));
});
test('accepts immutable UAT image digests only',()=>{
 const ref='cractivityosuatc405.azurecr.io/activityos-api@sha256:'+'a'.repeat(64);assert.equal(assertImage(ref),ref);
 for(const value of [ref.replace('@sha256:'+ 'a'.repeat(64),':latest'),ref.replace('uatc405','prod'),ref.replace('activityos-api','unreviewed')])assert.throws(()=>assertImage(value));
});
