@description('Private UAT Key Vault name')
param vaultName string
@description('API identity principal')
param apiPrincipalId string
@description('Web identity principal')
param webPrincipalId string
@description('Migration identity principal')
param migrationPrincipalId string
resource vault 'Microsoft.KeyVault/vaults@2024-11-01' existing = { name: vaultName }
var access = [
  { name: 'runtime-database-url', principal: apiPrincipalId }
  { name: 'clerk-secret-key', principal: apiPrincipalId }
  { name: 'invitation-signing-secret', principal: apiPrincipalId }
  { name: 'clerk-secret-key', principal: webPrincipalId }
  { name: 'migration-database-url', principal: migrationPrincipalId }
]
resource secrets 'Microsoft.KeyVault/vaults/secrets@2024-11-01' existing = [for entry in access: {
  name: entry.name
  parent: vault
}]
resource grants 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for (entry, i) in access: {
  name: guid(secrets[i].id, entry.principal, 'read')
  scope: secrets[i]
  properties: { principalId: entry.principal, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6') }
}]
