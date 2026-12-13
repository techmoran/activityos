@description('Approved UAT-only prefix')
@allowed(['activityos-uat-c405'])
param prefix string = 'activityos-uat-c405'
resource apiId 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = { name: 'id-${prefix}-api' }
resource webId 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = { name: 'id-${prefix}-web' }
resource migrationId 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = { name: 'id-${prefix}-migration' }
// Run by the bootstrap operator only, after secret creation. Routine CI has no RBAC-write rights.
module access './modules/secret-access.bicep' = {
  name: 'secret-access'
  params: { vaultName: 'kv-${prefix}', apiPrincipalId: apiId.properties.principalId, webPrincipalId: webId.properties.principalId, migrationPrincipalId: migrationId.properties.principalId }
}
