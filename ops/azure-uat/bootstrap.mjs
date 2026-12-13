import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { assertUatDatabase, assertPrivateHost, DATABASE_HOST, connection } from './guards.mjs';
import { secret } from './vault.mjs';
const fresh = () => randomBytes(32).toString('base64url');
let db;
try {
  if (process.env.ACTIVITYOS_ENVIRONMENT !== 'uat') throw new Error('UAT only');
  const input=JSON.parse(process.env.BOOTSTRAP_BUNDLE ?? '{}');
  if (!input.adminPassword || input.adminPassword.length<32 || !/^sk_(test|live)_/.test(input.clerkSecretKey ?? '')) throw new Error('Hosted credentials required');
  const url=connection('activityos_bootstrap',input.adminPassword); assertUatDatabase(url); await assertPrivateHost(DATABASE_HOST,1);
  db=new PrismaClient({datasourceUrl:url});
  await db.$transaction(async tx=>{
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('activityos-uat-bootstrap'))");
    const currentKey=await secret('clerk-secret-key');
    if (currentKey && currentKey!==input.clerkSecretKey) throw new Error('Existing secret differs; explicit rotation required');
    const existing=await tx.$queryRawUnsafe("SELECT tablename FROM pg_tables WHERE schemaname='public'");
    // Pre-create the allowlisted trusted extension with the temporary administrator.
    // Later migrations can remain a limited database-scoped role.
    await tx.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS btree_gist');
    const priorRuntime=await secret('runtime-database-url'), priorMigration=await secret('migration-database-url');
    if (existing.length && (!priorRuntime || !priorMigration || !currentKey)) throw new Error('Existing schema without complete bootstrap evidence');
    const runtimeUrl=priorRuntime ?? connection('activityos_runtime',fresh());
    const migrationUrl=priorMigration ?? connection('activityos_migrator',fresh());
    for (const [name,dsn] of [['activityos_runtime',runtimeUrl],['activityos_migrator',migrationUrl]]) {
      const u=assertUatDatabase(dsn); if(decodeURIComponent(u.username)!==name)throw new Error('Stored identity mismatch');
      const rows=await tx.$queryRawUnsafe('SELECT rolsuper,rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname=$1',name);
      if(rows.length && !(name==='activityos_runtime'?priorRuntime:priorMigration))throw new Error('Existing role without stored bootstrap evidence');
      if(rows.length && (rows[0].rolsuper||rows[0].rolcreaterole||rows[0].rolcreatedb))throw new Error('Unexpected role privileges');
      const password=decodeURIComponent(u.password);if(!/^[A-Za-z0-9_-]{43}$/.test(password))throw new Error('Unexpected generated password');
      if(!rows.length)await tx.$executeRawUnsafe(`CREATE ROLE ${name} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION`);
    }
    await tx.$executeRawUnsafe('GRANT CONNECT, CREATE ON DATABASE activityos_pilot TO activityos_migrator');
    await tx.$executeRawUnsafe('GRANT USAGE, CREATE ON SCHEMA public TO activityos_migrator');
    await tx.$executeRawUnsafe('GRANT CONNECT ON DATABASE activityos_pilot TO activityos_runtime');
    await tx.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO activityos_runtime');
    await tx.$executeRawUnsafe('ALTER DEFAULT PRIVILEGES FOR ROLE activityos_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO activityos_runtime');
    await tx.$executeRawUnsafe('ALTER DEFAULT PRIVILEGES FOR ROLE activityos_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO activityos_runtime');
    // Persist credentials before the role transaction commits. Retried bootstrap reuses
    // these values; it never rotates or overwrites an existing credential silently.
    if(!priorRuntime)await secret('runtime-database-url',runtimeUrl);
    if(!priorMigration)await secret('migration-database-url',migrationUrl);
    if(!currentKey)await secret('clerk-secret-key',input.clerkSecretKey);
    if(!await secret('invitation-signing-secret'))await secret('invitation-signing-secret',fresh()+fresh());
  },{timeout:120000});
  console.log('Private UAT bootstrap verified; no application records created.');
} catch { console.error('Private UAT bootstrap failed. Inspect private operator evidence; do not reset or reopen network access.');process.exitCode=1; }
finally { await db?.$disconnect(); }
