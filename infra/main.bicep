targetScope = 'subscription'

@description('Acceptance-testing region; no existing local resources are referenced.')
param location string = 'westus2'
@description('Fixed namespace prevents accidental production reuse.')
@allowed(['activityos-uat-c405'])
param prefix string = 'activityos-uat-c405'
@description('Fresh database administrator password; supply securely, never commit parameters containing it.')
@secure()
@minLength(32)
param databaseAdminPassword string
@description('Grant temporary bootstrap vault access only for the initial operator setup.')
param bootstrapAccessEnabled bool = false
@description('Recipient for test-environment spending alerts.')
param budgetEmail string
@description('Budget alert threshold, not a spending cap. Existing subscription spending limit stays on.')
@minValue(1)
@maxValue(110)
param monthlyBudget int = 100
@description('Start of current UTC month for Azure budget accounting.')
param budgetStart string = utcNow('yyyy-MM-01T00:00:00Z')

var tags = { workload: 'activityos', environment: 'uat', purpose: 'acceptance-testing-only', managedBy: 'bicep' }
resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-${prefix}'
  location: location
  tags: tags
}
resource ciRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(subscription().subscriptionId, prefix, 'uat-deployer')
  properties: {
    roleName: '${prefix}-deployer'
    type: 'CustomRole'
    assignableScopes: [rg.id]
    permissions: [{ actions: [
      'Microsoft.Resources/deployments/*'
      'Microsoft.App/containerApps/read'
      'Microsoft.App/containerApps/write'
      'Microsoft.App/containerApps/revisions/read'
      'Microsoft.App/containerApps/revisions/activate/action'
      'Microsoft.App/containerApps/revisions/deactivate/action'
      'Microsoft.App/managedEnvironments/read'
      'Microsoft.DBforPostgreSQL/flexibleServers/read'
      'Microsoft.KeyVault/vaults/read'
      'Microsoft.Resources/subscriptions/resourceGroups/read'
      'Microsoft.App/jobs/read'
      'Microsoft.App/jobs/write'
      'Microsoft.App/jobs/start/action'
      'Microsoft.App/jobs/executions/read'
      'Microsoft.ManagedIdentity/userAssignedIdentities/read'
      'Microsoft.ContainerRegistry/registries/read'
    ], notActions: [], dataActions: [], notDataActions: [] }]
  }
}
module foundation './modules/foundation.bicep' = {
  name: '${prefix}-foundation'
  scope: rg
  params: {
    location: location
    prefix: prefix
    ciRoleDefinitionId: ciRole.id
    tags: tags
    databaseAdminPassword: databaseAdminPassword
    bootstrapAccessEnabled: bootstrapAccessEnabled
    budgetEmail: budgetEmail
    monthlyBudget: monthlyBudget
    budgetStart: budgetStart
  }
}
output resourceGroupName string = rg.name
output foundation object = foundation.outputs.endpoints
