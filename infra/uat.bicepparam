using './main.bicep'
param location = 'westus2'
param prefix = 'activityos-uat-c405'
param databaseAdminPassword = readEnvironmentVariable('UAT_DATABASE_ADMIN_PASSWORD')
param budgetEmail = readEnvironmentVariable('UAT_BUDGET_EMAIL')
param monthlyBudget = 100
