@description('Azure region')
param location string
@description('UAT-only resource prefix')
param prefix string
@description('Subscription-scoped custom deployer role, assignable only to this UAT resource group')
param ciRoleDefinitionId string
@description('Nonsecret resource tags')
param tags object
@description('Fresh bootstrap-only database administrator password')
@secure()
param databaseAdminPassword string
@description('Temporary bootstrap vault write permission; disabled for normal infrastructure updates')
param bootstrapAccessEnabled bool = false
@description('Spending alert recipient')
param budgetEmail string
@description('Monthly budget in USD')
param monthlyBudget int
@description('Budget period start')
param budgetStart string

var appSubnetPrefix = '10.84.0.0/24'
var pgSubnetPrefix = '10.84.1.0/27'
var endpointSubnetPrefix = '10.84.2.0/27'
var appSubnetId = resourceId('Microsoft.Network/virtualNetworks/subnets', 'vnet-${prefix}', 'apps')
var pgSubnetId = resourceId('Microsoft.Network/virtualNetworks/subnets', 'vnet-${prefix}', 'postgres')
var endpointSubnetId = resourceId('Microsoft.Network/virtualNetworks/subnets', 'vnet-${prefix}', 'endpoints')
resource pgNsg 'Microsoft.Network/networkSecurityGroups@2024-07-01' = {
  name: 'nsg-${prefix}-pg'
  location: location
  tags: tags
  properties: { securityRules: [
    { name: 'AppPostgres', properties: { priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', sourceAddressPrefix: appSubnetPrefix, sourcePortRange: '*', destinationAddressPrefix: pgSubnetPrefix, destinationPortRange: '5432' } }
    { name: 'PostgresInternal', properties: { priority: 110, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', sourceAddressPrefix: pgSubnetPrefix, sourcePortRange: '*', destinationAddressPrefix: pgSubnetPrefix, destinationPortRange: '5432' } }
    { name: 'DenyOtherInbound', properties: { priority: 4000, direction: 'Inbound', access: 'Deny', protocol: '*', sourceAddressPrefix: '*', sourcePortRange: '*', destinationAddressPrefix: '*', destinationPortRange: '*' } }
  ] }
}
resource endpointNsg 'Microsoft.Network/networkSecurityGroups@2024-07-01' = {
  name: 'nsg-${prefix}-pe'
  location: location
  tags: tags
  properties: { securityRules: [
    { name: 'AppSecretsHttps', properties: { priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', sourceAddressPrefix: appSubnetPrefix, sourcePortRange: '*', destinationAddressPrefix: endpointSubnetPrefix, destinationPortRange: '443' } }
    { name: 'DenyOtherInbound', properties: { priority: 4000, direction: 'Inbound', access: 'Deny', protocol: '*', sourceAddressPrefix: '*', sourcePortRange: '*', destinationAddressPrefix: '*', destinationPortRange: '*' } }
  ] }
}
resource vnet 'Microsoft.Network/virtualNetworks@2024-07-01' = {
  name: 'vnet-${prefix}'
  location: location
  tags: tags
  properties: {
    addressSpace: { addressPrefixes: ['10.84.0.0/16'] }
    subnets: [
      { name: 'apps', properties: { addressPrefix: appSubnetPrefix, delegations: [{ name: 'container-apps', properties: { serviceName: 'Microsoft.App/environments' } }] } }
      { name: 'postgres', properties: { addressPrefix: pgSubnetPrefix, networkSecurityGroup: { id: pgNsg.id }, delegations: [{ name: 'postgres', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }] } }
      { name: 'endpoints', properties: { addressPrefix: endpointSubnetPrefix, networkSecurityGroup: { id: endpointNsg.id }, privateEndpointNetworkPolicies: 'Enabled' } }
    ]
  }
}
resource pgDns 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: 'uat.postgres.database.azure.com'
  location: 'global'
  tags: tags
}
resource pgDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: pgDns
  name: 'link-${prefix}'
  location: 'global'
  properties: { registrationEnabled: false, virtualNetwork: { id: vnet.id } }
}
resource kvDns 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: 'privatelink.vaultcore.azure.net'
  location: 'global'
  tags: tags
}
resource kvDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: kvDns
  name: 'link-${prefix}'
  location: 'global'
  properties: { registrationEnabled: false, virtualNetwork: { id: vnet.id } }
}
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-${prefix}'
  location: location
  tags: tags
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 30, workspaceCapping: { dailyQuotaGb: json('0.1') }, publicNetworkAccessForIngestion: 'Enabled', publicNetworkAccessForQuery: 'Enabled' }
}
resource env 'Microsoft.App/managedEnvironments@2025-01-01' = {
  name: 'cae-${prefix}'
  location: location
  tags: tags
  properties: {
    vnetConfiguration: { infrastructureSubnetId: appSubnetId, internal: false }
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
    appLogsConfiguration: { destination: 'azure-monitor' }
    zoneRedundant: false
  }
  dependsOn: [vnet]
}
resource envLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'platform-logs'
  scope: env
  properties: { workspaceId: logs.id, logs: [{ categoryGroup: 'allLogs', enabled: true }], metrics: [{ category: 'AllMetrics', enabled: true }] }
}
// ACR Basic has no Private Link support. Public endpoint remains authenticated;
// no admin user or anonymous pulls. Images contain code only, never application data.
resource registry 'Microsoft.ContainerRegistry/registries@2025-04-01' = {
  //checkov:skip=CKV_AZURE_139:UAT budget exception - ACR Basic is auth-only public; DB and Key Vault remain private.
  //checkov:skip=CKV_AZURE_163:High/critical image vulnerabilities are blocked by pinned Trivy CI scan, without paid Defender.
  //checkov:skip=CKV_AZURE_166:Basic lacks quarantine; CI gates scans and promotes immutable image digests only.
  name: replace('cr${prefix}', '-', '')
  location: location
  tags: tags
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false, anonymousPullEnabled: false, publicNetworkAccess: 'Enabled', policies: { quarantinePolicy: { status: 'disabled' }, trustPolicy: { status: 'disabled', type: 'Notary' } } }
}
resource vault 'Microsoft.KeyVault/vaults@2024-11-01' = {
  name: 'kv-${prefix}'
  location: location
  tags: tags
  properties: {
    tenantId: tenant().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    enablePurgeProtection: true
    publicNetworkAccess: 'Disabled'
    networkAcls: { bypass: 'None', defaultAction: 'Deny', ipRules: [], virtualNetworkRules: [] }
    accessPolicies: []
  }
}
resource kvEndpoint 'Microsoft.Network/privateEndpoints@2024-07-01' = {
  name: 'pe-${prefix}-kv'
  location: location
  tags: tags
  properties: { subnet: { id: endpointSubnetId }, privateLinkServiceConnections: [{ name: 'vault', properties: { privateLinkServiceId: vault.id, groupIds: ['vault'] } }] }
  dependsOn: [vnet]
}
resource kvDnsGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-07-01' = {
  parent: kvEndpoint
  name: 'vault'
  properties: { privateDnsZoneConfigs: [{ name: 'vault', properties: { privateDnsZoneId: kvDns.id } }] }
}
resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: 'pg-${prefix}'
  location: location
  tags: tags
  sku: { name: 'Standard_B1ms', tier: 'Burstable' }
  properties: {
    version: '17'
    administratorLogin: 'activityos_bootstrap'
    administratorLoginPassword: databaseAdminPassword
    authConfig: { passwordAuth: 'Enabled', activeDirectoryAuth: 'Disabled' }
    storage: { storageSizeGB: 32, autoGrow: 'Disabled' }
    backup: { backupRetentionDays: 7, geoRedundantBackup: 'Disabled' }
    highAvailability: { mode: 'Disabled' }
    network: { delegatedSubnetResourceId: pgSubnetId, privateDnsZoneArmResourceId: pgDns.id, publicNetworkAccess: 'Disabled' }
  }
  dependsOn: [pgDnsLink]
}
resource db 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: pg
  name: 'activityos_pilot'
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
}
resource vaultLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'audit'
  scope: vault
  properties: { workspaceId: logs.id, logs: [{ category: 'AuditEvent', enabled: true }], metrics: [{ category: 'AllMetrics', enabled: true }] }
}
resource pgLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'errors-and-metrics'
  scope: pg
  properties: { workspaceId: logs.id, logs: [{ category: 'PostgreSQLLogs', enabled: true }], metrics: [{ category: 'AllMetrics', enabled: true }] }
}
resource pgExtensions 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: pg
  name: 'azure.extensions'
  properties: { value: 'BTREE_GIST', source: 'user-override' }
}
resource pgTls 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: pg
  name: 'require_secure_transport'
  properties: { value: 'on', source: 'user-override' }
}
resource pgTlsVersion 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: pg
  name: 'ssl_min_protocol_version'
  properties: { value: 'TLSv1.2', source: 'user-override' }
}
resource identities 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' = [for purpose in ['api', 'web', 'migration', 'bootstrap', 'ci']: {
  name: 'id-${prefix}-${purpose}'
  location: location
  tags: tags
}]
resource imagePull 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for i in range(0, 4): {
  name: guid(registry.id, identities[i].id, 'AcrPull')
  scope: registry
  properties: { principalId: identities[i].properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d') }
}]
resource secretsBootstrap 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (bootstrapAccessEnabled) {
  name: guid(vault.id, identities[3].id, 'bootstrap')
  scope: vault
  properties: { principalId: identities[3].properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b86a8fe4-44ce-4948-aee5-eccb2c155cd7') }
}
resource ciFederation 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2024-11-30' = {
  parent: identities[4]
  name: 'github-uat'
  properties: { issuer: 'https://token.actions.githubusercontent.com', audiences: ['api://AzureADTokenExchange'], subject: 'repo:techmoran/activityos:environment:uat' }
}
resource ciPush 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, identities[4].id, 'AcrPush')
  scope: registry
  properties: { principalId: identities[4].properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '8311e382-0749-4cb8-b61a-304f252e45ec') }
}
// CI deploys only applications/jobs in this RG. No role assignment, secret-list,
// network, database or subscription-management permissions are granted.
// CI may attach only the three runtime/migration identities, never bootstrap.
resource ciIdentityAssign 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for i in range(0, 3): {
  name: guid(identities[i].id, identities[4].id, 'identity-operator')
  scope: identities[i]
  properties: { principalId: identities[4].properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'f1a07417-d97a-45cb-824c-7a7467783830') }
}]
resource ciDeploy 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(resourceGroup().id, identities[4].id, ciRoleDefinitionId)
  properties: { principalId: identities[4].properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: ciRoleDefinitionId }
}
resource budget 'Microsoft.Consumption/budgets@2024-08-01' = {
  name: '${prefix}-monthly'
  properties: {
    category: 'Cost'
    amount: monthlyBudget
    timeGrain: 'Monthly'
    timePeriod: { startDate: budgetStart }
    notifications: {
      Actual80: { enabled: true, operator: 'GreaterThanOrEqualTo', threshold: 80, thresholdType: 'Actual', contactEmails: [budgetEmail] }
      Actual100: { enabled: true, operator: 'GreaterThanOrEqualTo', threshold: 100, thresholdType: 'Actual', contactEmails: [budgetEmail] }
      Forecast100: { enabled: true, operator: 'GreaterThanOrEqualTo', threshold: 100, thresholdType: 'Forecasted', contactEmails: [budgetEmail] }
    }
  }
}
output endpoints object = {
  environmentName: env.name
  environmentId: env.id
  defaultDomain: env.properties.defaultDomain
  registryName: registry.name
  registryServer: registry.properties.loginServer
  vaultName: vault.name
  vaultUri: vault.properties.vaultUri
  databaseHost: pg.properties.fullyQualifiedDomainName
  databaseName: db.name
  ciClientId: identities[4].properties.clientId
  tenantId: tenant().tenantId
  subscriptionId: subscription().subscriptionId
  bootstrapSecretsAssignmentId: extensionResourceId(vault.id, 'Microsoft.Authorization/roleAssignments', guid(vault.id, identities[3].id, 'bootstrap'))
  webOrigin: 'https://ca-${prefix}-web.${env.properties.defaultDomain}'
  apiOrigin: 'https://ca-${prefix}-api.${env.properties.defaultDomain}'
}
