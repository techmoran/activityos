// Bootstrap administers database/schema access, but is not a member of the
// migration role on PostgreSQL16+. Default privileges must be set by their owner.
export async function grantBootstrapAccess(db) {
 await db.$executeRawUnsafe('GRANT CONNECT, CREATE ON DATABASE activityos_pilot TO activityos_migrator');
 await db.$executeRawUnsafe('GRANT USAGE, CREATE ON SCHEMA public TO activityos_migrator');
 await db.$executeRawUnsafe('GRANT CONNECT ON DATABASE activityos_pilot TO activityos_runtime');
 await db.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO activityos_runtime');
}
export async function grantRuntimeAccess(db) {
 await db.$executeRawUnsafe('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO activityos_runtime');
 await db.$executeRawUnsafe('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO activityos_runtime');
 await db.$executeRawUnsafe('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO activityos_runtime');
 await db.$executeRawUnsafe('REVOKE ALL ON TABLE _prisma_migrations FROM activityos_runtime');
 await db.$executeRawUnsafe('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO activityos_runtime');
}
