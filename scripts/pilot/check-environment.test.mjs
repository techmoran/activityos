import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEnvironment } from './check-environment.mjs';
const config={NODE_ENV:'production',API_HOST:'0.0.0.0',CLERK_SECRET_KEY:'sk_live_fixture',CLERK_PUBLISHABLE_KEY:'pk_live_fixture',CLERK_ISSUER:'https://auth.example.test',WEB_ORIGIN:'https://app.example.test',GUARDIAN_INVITATION_ORIGIN:'https://app.example.test',GUARDIAN_INVITATION_SECRET:'x'.repeat(32),ACTIVITYOS_REGISTRATION_MODE:'invite-only',ACTIVITYOS_PILOT_OWNER_EMAILS:'owner@example.test',ACTIVITYOS_TERMS_URL:'https://example.test/terms',ACTIVITYOS_TERMS_VERSION:'v1',ACTIVITYOS_PRIVACY_URL:'https://example.test/privacy',ACTIVITYOS_PRIVACY_VERSION:'v1',DATABASE_URL:'postgresql://fixture:fixture@private-pg.example.test/activityos_pilot'};
test('accepts a fresh isolated hosted pilot configuration with mail paused',()=>assert.deepEqual(checkEnvironment(config),[]));
test('rejects local databases, public registration, missing approvals and insecure origins',()=>{
 for(const change of [{DATABASE_URL:'postgresql://localhost/activityos'},{ACTIVITYOS_REGISTRATION_MODE:'public'},{ACTIVITYOS_PILOT_OWNER_EMAILS:''},{WEB_ORIGIN:'http://localhost:3000'},{GUARDIAN_INVITATION_ORIGIN:'https://other.example.test'},{ACTIVITYOS_LOCAL_POLICIES:'true'},{CLERK_SECRET_KEY:'sk_test_fixture'},{ACTIVITYOS_PRIVACY_VERSION:''}])assert.ok(checkEnvironment({...config,...change}).length>0);
});
test('rejects delivery without credentials and accepts only deliberately configured Resend',()=>{
 assert.ok(checkEnvironment({...config,GUARDIAN_MAIL_MODE:'resend'}).length>0);
 assert.deepEqual(checkEnvironment({...config,GUARDIAN_MAIL_MODE:'resend',RESEND_API_KEY:'re_fixture',RESEND_FROM:'ActivityOS <notifications@example.test>'}),[]);
});
test('validates web build-time URL and production authentication separately',()=>{
 const web={NODE_ENV:'production',NEXT_PUBLIC_API_URL:'https://api.example.test/api/v1',NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:'pk_live_fixture',CLERK_SECRET_KEY:'sk_live_fixture'};
 assert.deepEqual(checkEnvironment(web,'web'),[]);
 assert.ok(checkEnvironment({...web,NEXT_PUBLIC_API_URL:'http://localhost:4000'},'web').length>0);
});
