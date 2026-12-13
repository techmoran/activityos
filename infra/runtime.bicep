@description('UAT resource prefix; production targets are unsupported')
@allowed(['activityos-uat-c405'])
param prefix string = 'activityos-uat-c405'
@description('Immutable API image reference in the UAT registry')
param apiImage string
@description('Immutable web image reference in the UAT registry')
param webImage string
@description('Hosted test Clerk public key, never a local secret')
param clerkPublishableKey string
@description('Exact Clerk session issuer for the independent hosted test instance')
param clerkIssuer string
@description('Comma-separated approved test-owner emails')
param approvedOwnerEmails string
@description('Reviewed public HTTPS test terms URL')
param termsUrl string
@description('Terms revision')
param termsVersion string
@description('Reviewed public HTTPS test privacy URL')
param privacyUrl string
@description('Privacy revision')
param privacyVersion string
@description('Run the API minimum replica after migration. This is not a pause switch; deactivate revisions to stop writers')
param apiEnabled bool = false
@description('Required migration identity has already initialized the database')
param databaseReady bool = false
@description('Unique suffix for this release attempt; avoids inactive same-image retries')
@minLength(1)
@maxLength(32)
param releaseRevision string

resource env 'Microsoft.App/managedEnvironments@2025-01-01' existing = { name: 'cae-${prefix}' }
resource registry 'Microsoft.ContainerRegistry/registries@2025-04-01' existing = { name: replace('cr${prefix}', '-', '') }
resource vault 'Microsoft.KeyVault/vaults@2024-11-01' existing = { name: 'kv-${prefix}' }
resource apiId 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = { name: 'id-${prefix}-api' }
resource webId 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = { name: 'id-${prefix}-web' }
resource migrationId 'Microsoft.ManagedIdentity/userAssignedIdentities@2024-11-30' existing = { name: 'id-${prefix}-migration' }
var webOrigin = 'https://ca-${prefix}-web.${env.properties.defaultDomain}'
var apiOrigin = 'https://ca-${prefix}-api.${env.properties.defaultDomain}'
resource migrate 'Microsoft.App/jobs@2025-01-01' = {
  name: 'job-${prefix}-migrate'
  location: resourceGroup().location
  tags: { environment: 'uat', purpose: 'acceptance-testing-only' }
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${migrationId.id}': {} } }
  properties: {
    environmentId: env.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 900
      replicaRetryLimit: 0
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      registries: [{ server: registry.properties.loginServer, identity: migrationId.id }]
      secrets: [{ name: 'database-url', keyVaultUrl: '${vault.properties.vaultUri}secrets/migration-database-url', identity: migrationId.id }]
    }
    template: { containers: [{
      name: 'migration'
      image: apiImage
      command: ['node', 'ops/azure-uat/migrate.mjs']
      resources: { cpu: json('0.25'), memory: '0.5Gi' }
      env: [
        { name: 'DATABASE_URL', secretRef: 'database-url' }
        { name: 'ACTIVITYOS_ENVIRONMENT', value: 'uat' }
        { name: 'NODE_ENV', value: 'production' }
      ]
    }] }
  }
}
resource api 'Microsoft.App/containerApps@2025-01-01' = if (databaseReady) {
  name: 'ca-${prefix}-api'
  location: resourceGroup().location
  tags: { environment: 'uat', purpose: 'acceptance-testing-only' }
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${apiId.id}': {} } }
  properties: {
    managedEnvironmentId: env.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: { external: true, allowInsecure: false, targetPort: 4000, transport: 'http' }
      registries: [{ server: registry.properties.loginServer, identity: apiId.id }]
      secrets: [
        { name: 'database-url', keyVaultUrl: '${vault.properties.vaultUri}secrets/runtime-database-url', identity: apiId.id }
        { name: 'clerk-secret', keyVaultUrl: '${vault.properties.vaultUri}secrets/clerk-secret-key', identity: apiId.id }
        { name: 'invitation-secret', keyVaultUrl: '${vault.properties.vaultUri}secrets/invitation-signing-secret', identity: apiId.id }
      ]
    }
    template: {
      revisionSuffix: releaseRevision
      scale: { minReplicas: apiEnabled ? 1 : 0, maxReplicas: 1 }
      containers: [{
        name: 'api'
        image: apiImage
        resources: { cpu: json('0.25'), memory: '0.5Gi' }
        probes: [
          { type: 'Startup', httpGet: { path: '/api/v1/health', port: 4000, scheme: 'HTTP' }, periodSeconds: 5, failureThreshold: 36 }
          { type: 'Readiness', httpGet: { path: '/api/v1/health', port: 4000, scheme: 'HTTP' }, periodSeconds: 10, failureThreshold: 3 }
          { type: 'Liveness', tcpSocket: { port: 4000 }, periodSeconds: 20, failureThreshold: 3 }
        ]
        env: [
          { name: 'DATABASE_URL', secretRef: 'database-url' }
          { name: 'CLERK_SECRET_KEY', secretRef: 'clerk-secret' }
          { name: 'GUARDIAN_INVITATION_SECRET', secretRef: 'invitation-secret' }
          { name: 'NODE_ENV', value: 'production' }
          { name: 'NODE_OPTIONS', value: '--max-old-space-size=320' }
          { name: 'API_HOST', value: '0.0.0.0' }
          { name: 'PORT', value: '4000' }
          { name: 'ACTIVITYOS_ENVIRONMENT', value: 'uat' }
          { name: 'WEB_ORIGIN', value: webOrigin }
          { name: 'GUARDIAN_INVITATION_ORIGIN', value: webOrigin }
          { name: 'GUARDIAN_MAIL_MODE', value: '' }
          { name: 'CLERK_PUBLISHABLE_KEY', value: clerkPublishableKey }
          { name: 'CLERK_ISSUER', value: clerkIssuer }
          { name: 'ACTIVITYOS_REGISTRATION_MODE', value: 'invite-only' }
          { name: 'ACTIVITYOS_PILOT_OWNER_EMAILS', value: approvedOwnerEmails }
          { name: 'ACTIVITYOS_LOCAL_POLICIES', value: 'false' }
          { name: 'ACTIVITYOS_TERMS_URL', value: termsUrl }
          { name: 'ACTIVITYOS_TERMS_VERSION', value: termsVersion }
          { name: 'ACTIVITYOS_PRIVACY_URL', value: privacyUrl }
          { name: 'ACTIVITYOS_PRIVACY_VERSION', value: privacyVersion }
          { name: 'MAKE_UP_BOOKING_ADMIN_ENABLED', value: 'true' }
          { name: 'SCHEDULING_SAFETY_ENABLED', value: 'true' }
          { name: 'RECURRING_SCHEDULING_ENABLED', value: 'true' }
          { name: 'ATTENDANCE_SECTION_WRITES_ENABLED', value: 'true' }
          { name: 'GROUP_CREDIT_POLICY_WRITES_ENABLED', value: 'true' }
        ]
      }]
    }
  }
}
resource web 'Microsoft.App/containerApps@2025-01-01' = if (databaseReady) {
  name: 'ca-${prefix}-web'
  location: resourceGroup().location
  tags: { environment: 'uat', purpose: 'acceptance-testing-only' }
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${webId.id}': {} } }
  properties: {
    managedEnvironmentId: env.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: { external: true, allowInsecure: false, targetPort: 3000, transport: 'http' }
      registries: [{ server: registry.properties.loginServer, identity: webId.id }]
      secrets: [{ name: 'clerk-secret', keyVaultUrl: '${vault.properties.vaultUri}secrets/clerk-secret-key', identity: webId.id }]
    }
    template: {
      revisionSuffix: releaseRevision
      scale: { minReplicas: 0, maxReplicas: 1 }
      containers: [{
        name: 'web'
        image: webImage
        resources: { cpu: json('0.25'), memory: '0.5Gi' }
        probes: [
          { type: 'Startup', httpGet: { path: '/sign-in', port: 3000, scheme: 'HTTP' }, periodSeconds: 5, failureThreshold: 36 }
          { type: 'Readiness', httpGet: { path: '/sign-in', port: 3000, scheme: 'HTTP' }, periodSeconds: 10, failureThreshold: 3 }
          { type: 'Liveness', tcpSocket: { port: 3000 }, periodSeconds: 20, failureThreshold: 3 }
        ]
        env: [
          { name: 'CLERK_SECRET_KEY', secretRef: 'clerk-secret' }
          { name: 'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', value: clerkPublishableKey }
          { name: 'NEXT_PUBLIC_API_URL', value: '${apiOrigin}/api/v1' }
          { name: 'NODE_ENV', value: 'production' }
          { name: 'NODE_OPTIONS', value: '--max-old-space-size=320' }
          { name: 'PORT', value: '3000' }
          { name: 'ACTIVITYOS_ENVIRONMENT', value: 'uat' }
          { name: 'ACTIVITYOS_LOCAL_POLICIES', value: 'false' }
        ]
      }]
    }
  }
}
output webOrigin string = webOrigin
output apiOrigin string = apiOrigin
output migrationJob string = migrate.name
