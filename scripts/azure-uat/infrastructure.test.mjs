import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {join} from 'node:path';
const root=process.env.BICEP_COMPILED_DIR??'/tmp';
function resources(t){return(t.resources??[]).flatMap(r=>[r,...(r.properties?.template?resources(r.properties.template):[])]);}
const foundation=resources(JSON.parse(readFileSync(join(root,'main.json'),'utf8')));
const runtime=resources(JSON.parse(readFileSync(join(root,'runtime.json'),'utf8')));
test('database and Key Vault are private with isolated subnets and no broad firewall',()=>{
 const pg=foundation.find(r=>r.type==='Microsoft.DBforPostgreSQL/flexibleServers');assert.equal(pg.properties.network.publicNetworkAccess,'Disabled');assert.ok(pg.properties.network.delegatedSubnetResourceId);assert.ok(pg.properties.network.privateDnsZoneArmResourceId);
 assert.ok(!foundation.some(r=>r.type.endsWith('/firewallRules')));
 const kv=foundation.find(r=>r.type==='Microsoft.KeyVault/vaults');assert.equal(kv.properties.publicNetworkAccess,'Disabled');assert.equal(kv.properties.enableRbacAuthorization,true);assert.equal(kv.properties.enablePurgeProtection,true);
 const vnet=foundation.find(r=>r.type==='Microsoft.Network/virtualNetworks');assert.equal(vnet.properties.subnets.length,3);assert.equal(vnet.properties.subnets[0].properties.delegations[0].properties.serviceName,'Microsoft.App/environments');
});
test('credit-sensitive features are bounded; no paid environment private endpoint or dedicated profile',()=>{
 const env=foundation.find(r=>r.type==='Microsoft.App/managedEnvironments');assert.deepEqual(env.properties.workloadProfiles,[{name:'Consumption',workloadProfileType:'Consumption'}]);
 assert.ok(!foundation.some(r=>r.type==='Microsoft.Network/natGateways'));
 const pg=foundation.find(r=>r.type==='Microsoft.DBforPostgreSQL/flexibleServers');assert.equal(pg.properties.storage.storageSizeGB,32);assert.equal(pg.properties.storage.autoGrow,'Disabled');
 for(const app of runtime.filter(r=>r.type==='Microsoft.App/containerApps')){assert.equal(app.properties.template.scale.maxReplicas,1);assert.equal(app.properties.configuration.ingress.allowInsecure,false);assert.equal(app.properties.template.containers[0].resources.cpu,"[json('0.25')]");}
});
test('CI does not receive role-management or secret-list rights; exact repo/environment trust',()=>{
 const role=foundation.find(r=>r.type==='Microsoft.Authorization/roleDefinitions');const actions=role.properties.permissions.flatMap(p=>p.actions);assert.ok(!actions.some(a=>a==='*'||/roleAssignments|listSecrets|listKeys|listCredentials|userAssignedIdentities\/assign/.test(a)));
 const trust=foundation.find(r=>r.type.endsWith('/federatedIdentityCredentials'));assert.equal(trust.properties.subject,'repo:techmoran/activityos:environment:uat');
 const acr=foundation.find(r=>r.type==='Microsoft.ContainerRegistry/registries');assert.equal(acr.properties.adminUserEnabled,false);assert.equal(acr.properties.anonymousPullEnabled,false);
});
test('mail stays paused, test owner gate stays explicit and images are parameters',()=>{
 const api=runtime.find(r=>r.type==='Microsoft.App/containerApps'&&String(r.name).includes('-api'));
 const env=api.properties.template.containers[0].env;
 assert.equal(env.find(x=>x.name==='GUARDIAN_MAIL_MODE').value,'');assert.equal(env.find(x=>x.name==='ACTIVITYOS_REGISTRATION_MODE').value,'invite-only');
 assert.ok(!env.some(x=>x.name==='RESEND_API_KEY'));assert.ok(api.properties.template.containers[0].image.includes('parameters('));
});

test('bootstrap privilege defaults off and CI cannot assign the bootstrap identity',()=>{
 const main=JSON.parse(readFileSync(join(root,'main.json'),'utf8'));
 assert.equal(main.parameters.bootstrapAccessEnabled.defaultValue,false);
 const assignments=foundation.filter(r=>r.type==='Microsoft.Authorization/roleAssignments'&&JSON.stringify(r).includes('f1a07417-d97a-45cb-824c-7a7467783830'));
 assert.equal(assignments.length,1);assert.equal(assignments[0].copy.count,'[length(range(0, 3))]');
 const runtimeTemplates=runtime.filter(r=>r.type==='Microsoft.App/containerApps');
 assert.ok(runtimeTemplates.every(r=>r.properties.template.revisionSuffix==="[parameters('releaseRevision')]"));
});
