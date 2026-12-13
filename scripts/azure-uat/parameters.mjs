// Produces a private local parameter file. It never prints credentials or loads .env.
import {writeFileSync,chmodSync} from 'node:fs';
import {assertImage,GROUP,PREFIX,SUBSCRIPTION} from '../../ops/azure-uat/guards.mjs';
const mode=process.argv[2],out=process.argv[3];
if(!out || !['runtime','foundation','bootstrap','database'].includes(mode))throw new Error('Usage: parameters.mjs runtime|foundation|bootstrap PRIVATE_OUTPUT_FILE');
const required=k=>{const v=process.env[k];if(!v?.trim())throw new Error('Missing '+k);return v;};
let values={prefix:PREFIX};
if(mode==='database'){
 const password=required('UAT_DATABASE_ADMIN_PASSWORD');if(password.length<32)throw new Error('Fresh32+character password required');
 values={...values,databaseAdminPassword:password};
}else if(mode==='foundation'){
 const p=required('UAT_DATABASE_ADMIN_PASSWORD');if(p.length<32)throw new Error('Use a fresh32+character generated password.');
 values={...values,databaseAdminPassword:p,budgetEmail:required('UAT_BUDGET_EMAIL'),monthlyBudget:100,bootstrapAccessEnabled:process.env.UAT_BOOTSTRAP_ACCESS_ENABLED==='true'};
}else if(mode==='bootstrap'){
 values={...values,apiImage:assertImage(required('UAT_API_IMAGE')),bootstrapBundle:JSON.stringify({adminPassword:required('UAT_DATABASE_ADMIN_PASSWORD'),clerkSecretKey:required('UAT_CLERK_SECRET_KEY')})};
}else{
 const https=k=>{const v=required(k),u=new URL(v);if(u.protocol!=='https:'||u.username||u.password)throw new Error(k+' must be HTTPS');return v;};
 const key=required('UAT_CLERK_PUBLISHABLE_KEY');if(!/^pk_(test|live)_/.test(key))throw new Error('Independent hosted UAT Clerk application required.');
 const emails=required('UAT_APPROVED_OWNER_EMAILS');if(emails.split(',').some(e=>!/^\S+@[^\s@]+\.[^\s@]+$/.test(e.trim())))throw new Error('Invalid approved owner list');
 values={...values,apiImage:assertImage(required('UAT_API_IMAGE')),webImage:assertImage(required('UAT_WEB_IMAGE')),clerkPublishableKey:key,clerkIssuer:https('UAT_CLERK_ISSUER'),approvedOwnerEmails:emails,termsUrl:https('UAT_TERMS_URL'),termsVersion:required('UAT_TERMS_VERSION'),privacyUrl:https('UAT_PRIVACY_URL'),privacyVersion:required('UAT_PRIVACY_VERSION'),releaseRevision:required('UAT_RELEASE_REVISION'),databaseReady:process.env.UAT_DATABASE_READY==='true',apiEnabled:process.env.UAT_API_ENABLED==='true'};
}
writeFileSync(out,JSON.stringify({$schema:'https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#',contentVersion:'1.0.0.0',parameters:Object.fromEntries(Object.entries(values).map(([k,value])=>[k,{value}]))}),{mode:0o600});chmodSync(out,0o600);
console.log(`Prepared ${mode} parameters for ${GROUP} in subscription ${SUBSCRIPTION}; values redacted.`);
