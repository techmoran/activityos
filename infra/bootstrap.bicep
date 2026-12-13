@description('UAT-only resource prefix')
@allowed(['activityos-uat-c405'])
param prefix string = 'activityos-uat-c405'
@description('Immutable API image containing the private-network bootstrap program')
param apiImage string
@description('One-use bundle with fresh hosted credentials. Never commit or print.')
@secure()
param bootstrapBundle string
resource env 'Microsoft.App/managedEnvironments@2025-01-01' existing = { name: 'cae-${prefix}' }
resource registry 'Microsoft.ContainerRegistry/registries@2025-04-01' existing = { name: replace('cr${prefix}', '-', '') }
resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = { name: 'id-${prefix}-bootstrap' }
resource job 'Microsoft.App/jobs@2025-01-01' = {
  name: 'job-${prefix}-init'
  location: resourceGroup().location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${identity.id}': {} } }
  tags: { environment: 'uat', purpose: 'one-time-bootstrap' }
  properties: {
    environmentId: env.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 600
      replicaRetryLimit: 0
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      registries: [{ server: registry.properties.loginServer, identity: identity.id }]
      secrets: [{ name: 'bundle', value: bootstrapBundle }]
    }
    template: { containers: [{
      name: 'bootstrap'
      image: apiImage
      command: ['node', 'ops/azure-uat/bootstrap.mjs']
      resources: { cpu: json('0.25'), memory: '0.5Gi' }
      env: [{ name: 'BOOTSTRAP_BUNDLE', secretRef: 'bundle' }, { name: 'AZURE_CLIENT_ID', value: identity.properties.clientId }, { name: 'ACTIVITYOS_ENVIRONMENT', value: 'uat' }]
    }] }
  }
}
output bootstrapJob string = job.name
