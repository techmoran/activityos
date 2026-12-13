targetScope = 'resourceGroup'

@allowed(['activityos-uat-c405'])
param prefix string = 'activityos-uat-c405'
@allowed(['westus3'])
param databaseLocation string = 'westus3'
@secure()
@minLength(32)
param databaseAdminPassword string

var tags = { workload: 'activityos', environment: 'uat', purpose: 'acceptance-testing-only', managedBy: 'bicep' }
var appSubnetPrefix = '10.84.0.0/24'
var pgSubnetPrefix = '10.85.1.0/27'
var pgSubnetId = resourceId('Microsoft.Network/virtualNetworks/subnets', 'vnet-${prefix}-db-wus3', 'postgres')
resource appVnet 'Microsoft.Network/virtualNetworks@2024-07-01' existing = { name: 'vnet-${prefix}' }
resource pgDns 'Microsoft.Network/privateDnsZones@2020-06-01' existing = { name: 'uat.postgres.database.azure.com' }
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = { name: 'log-${prefix}' }
resource env 'Microsoft.App/managedEnvironments@2025-01-01' existing = { name: 'cae-${prefix}' }
resource registry 'Microsoft.ContainerRegistry/registries@2025-04-01' existing = { name: replace('cr${prefix}', '-', '') }
resource vault 'Microsoft.KeyVault/vaults@2024-11-01' existing = { name: 'kv-${prefix}' }
resource ciIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = { name: 'id-${prefix}-ci' }
resource bootstrapIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = { name: 'id-${prefix}-bootstrap' }
resource pgNsg 'Microsoft.Network/networkSecurityGroups@2024-07-01' = {
 name: 'nsg-${prefix}-pg-wus3'
 location: databaseLocation
 tags: tags
 properties: { securityRules: [
  { name: 'AppPostgres', properties: { priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', sourceAddressPrefix: appSubnetPrefix, sourcePortRange: '*', destinationAddressPrefix: pgSubnetPrefix, destinationPortRange: '5432' } }
  { name: 'PostgresInternal', properties: { priority: 110, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', sourceAddressPrefix: pgSubnetPrefix, sourcePortRange: '*', destinationAddressPrefix: pgSubnetPrefix, destinationPortRange: '5432' } }
  { name: 'DenyOtherInbound', properties: { priority: 4000, direction: 'Inbound', access: 'Deny', protocol: '*', sourceAddressPrefix: '*', sourcePortRange: '*', destinationAddressPrefix: '*', destinationPortRange: '*' } }
 ] }
}
resource databaseVnet 'Microsoft.Network/virtualNetworks@2024-07-01' = {
 name: 'vnet-${prefix}-db-wus3'
 location: databaseLocation
 tags: tags
 properties: { addressSpace: { addressPrefixes: ['10.85.0.0/16'] }, subnets: [
  { name: 'postgres', properties: { addressPrefix: pgSubnetPrefix, networkSecurityGroup: { id: pgNsg.id }, delegations: [{ name: 'postgres', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }] } }
 ] }
}
resource appToDatabase 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2024-07-01' = {
 parent: appVnet
 name: 'database-westus3'
 properties: { remoteVirtualNetwork: { id: databaseVnet.id }, allowVirtualNetworkAccess: true, allowForwardedTraffic: false, allowGatewayTransit: false, useRemoteGateways: false }
}
resource databaseToApp 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2024-07-01' = {
 parent: databaseVnet
 name: 'application-westus2'
 properties: { remoteVirtualNetwork: { id: appVnet.id }, allowVirtualNetworkAccess: true, allowForwardedTraffic: false, allowGatewayTransit: false, useRemoteGateways: false }
}
resource databaseDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
 parent: pgDns
 name: 'link-${prefix}-db-wus3'
 location: 'global'
 properties: { registrationEnabled: false, virtualNetwork: { id: databaseVnet.id } }
}
resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: 'pg-${prefix}'
  location: databaseLocation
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
  dependsOn: [databaseDnsLink, appToDatabase, databaseToApp]
}
resource db 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: pg
  name: 'activityos_pilot'
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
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
  ciClientId: ciIdentity.properties.clientId
  tenantId: tenant().tenantId
  subscriptionId: subscription().subscriptionId
  bootstrapSecretsAssignmentId: extensionResourceId(vault.id, 'Microsoft.Authorization/roleAssignments', guid(vault.id, bootstrapIdentity.id, 'bootstrap'))
  webOrigin: 'https://ca-${prefix}-web.${env.properties.defaultDomain}'
  apiOrigin: 'https://ca-${prefix}-api.${env.properties.defaultDomain}'
}
