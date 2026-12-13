const base=process.env.UAT_WEB_ORIGIN,api=process.env.UAT_API_ORIGIN;
for(const value of [base,api]){const u=new URL(value);if(u.protocol!=='https:'||!u.hostname.startsWith('ca-activityos-uat-c405-')||!u.hostname.endsWith('.azurecontainerapps.io'))throw new Error('Smoke checks target exact hosted UAT only.');}
for(const [url,status]of [[api+'/api/v1/health',200],[api+'/api/v1/students',401],[api+'/api/v1/workspaces',401],[base+'/sign-in',200],[base+'/pilot/terms',200],[base+'/pilot/privacy',200],[base+'/settings/setup',307],[base+'/staff/invite',200],[base+'/family/invite',200]]){
 let code=0;
 for(let attempt=0;attempt<12;attempt++){
  try{code=(await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(15000)})).status;if(code===status)break;}catch{}
  await new Promise(r=>setTimeout(r,5000));
 }
 if(code!==status)throw new Error('UAT health/authentication smoke gate failed for '+new URL(url).pathname+' ('+code+').');
 console.log(new URL(url).pathname+': '+code);
}
