import { spawnSync } from 'node:child_process';
import { readdirSync,readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { assertUatDatabase,assertPrivateHost,DATABASE_HOST } from './guards.mjs';
let db;
const quote=x=>'"'+x.replaceAll('"','""')+'"';
try {
  const u=assertUatDatabase(process.env.DATABASE_URL); if(decodeURIComponent(u.username)!=='activityos_migrator')throw new Error('Migration identity required');
  await assertPrivateHost(DATABASE_HOST,1); db=new PrismaClient();
  let writers=1;
  for(let i=0;i<30;i++){
    const [row]=await db.$queryRawUnsafe("SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND usename='activityos_runtime'");
    writers=row.count;if(!writers)break;await new Promise(r=>setTimeout(r,2000));
  }
  if(writers)throw new Error('UAT writer connections remain; no migration attempted');
  const migrations=new Map(readdirSync('prisma/migrations',{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>[x.name,createHash('sha256').update(readFileSync(`prisma/migrations/${x.name}/migration.sql`)).digest('hex')]));
  const [{present}]=await db.$queryRawUnsafe("SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS present");
  if(present){
    const rows=await db.$queryRawUnsafe('SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations');
    if(rows.some(r=>!r.rolled_back_at && (!r.finished_at || migrations.get(r.migration_name)!==r.checksum)))throw new Error('Migration history differs; manual recovery required');
  }
  const tables=await db.$queryRawUnsafe("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations' ORDER BY tablename");
  const evidence=[];
  for(const {tablename} of tables){
    const fields=await db.$queryRawUnsafe("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position",tablename);
    const cols=fields.map(x=>quote(x.column_name)).join(',');
    const query=`SELECT COALESCE(jsonb_agg(row ORDER BY row::text),'[]')::text AS value FROM (SELECT to_jsonb(t) row FROM (SELECT ${cols} FROM ${quote(tablename)}) t) s`;
    const [{value}]=await db.$queryRawUnsafe(query);evidence.push({query,digest:createHash('sha256').update(value).digest('hex')});
  }
  const [{marker}]=await db.$queryRawUnsafe("SELECT clock_timestamp()::text AS marker");
  console.log('UAT migration recovery marker (UTC): '+marker);
  const result=spawnSync(process.execPath,['node_modules/prisma/build/index.js','migrate','deploy'],{env:process.env,encoding:'utf8',timeout:600000,maxBuffer:4*1024*1024});
  // Raw CLI output can contain connection details; never publish it to public logs.
  if(result.status!==0){console.error('Prisma migration failed: '+((result.stdout+result.stderr).match(/\bP\d{4}\b/)?.[0]??'consult private operator evidence'));throw new Error('Migration failed');}
  const applied=await db.$queryRawUnsafe('SELECT migration_name,checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL');
  if(applied.length!==migrations.size || applied.some(r=>migrations.get(r.migration_name)!==r.checksum))throw new Error('Migration readback mismatch');
  for(const {query,digest} of evidence){const [{value}]=await db.$queryRawUnsafe(query);if(createHash('sha256').update(value).digest('hex')!==digest)throw new Error('Preexisting records changed');}
  await db.$executeRawUnsafe('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO activityos_runtime');
  await db.$executeRawUnsafe('REVOKE ALL ON TABLE _prisma_migrations FROM activityos_runtime');
  await db.$executeRawUnsafe('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO activityos_runtime');
  console.log(`Verified ${applied.length} migration checksums; preserved ${evidence.length} preexisting table-value digests.`);
} catch { console.error('UAT migration/preservation gate failed; keep applications stopped and use reviewed forward recovery.');process.exitCode=1; }
finally { await db?.$disconnect(); }
