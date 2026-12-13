import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {PrismaClient} from '@prisma/client';
import {grantBootstrapAccess,grantRuntimeAccess} from '../../ops/azure-uat/database-access.mjs';
const base=new URL(process.env.CI_DISPOSABLE_PG_URL??'');
if(process.env.CI!=='true'||base.hostname!=='127.0.0.1'||base.port!=='5433'||base.pathname!=='/postgres')throw new Error('Disposable loopback CI PostgreSQL only');
const setup=spawnSync('psql',[base.href,'-v','ON_ERROR_STOP=1'],{input:"CREATE ROLE activityos_bootstrap LOGIN PASSWORD 'ci-bootstrap-only' NOSUPERUSER CREATEDB CREATEROLE;\nCREATE DATABASE activityos_pilot OWNER activityos_bootstrap;",encoding:'utf8'});
if(setup.status!==0)throw new Error('Disposable privilege setup failed');
const client=(name,password)=>{const u=new URL(base);u.username=name;u.password=password;u.pathname='/activityos_pilot';return new PrismaClient({datasourceUrl:u.href});};
const admin=client('activityos_bootstrap','ci-bootstrap-only'),migrator=client('activityos_migrator','ci-migrator-only'),runtime=client('activityos_runtime','ci-runtime-only');
try{
 await admin.$transaction(async db=>{
  await db.$executeRawUnsafe("CREATE ROLE activityos_migrator LOGIN PASSWORD 'ci-migrator-only' NOSUPERUSER NOCREATEDB NOCREATEROLE");
  await db.$executeRawUnsafe("CREATE ROLE activityos_runtime LOGIN PASSWORD 'ci-runtime-only' NOSUPERUSER NOCREATEDB NOCREATEROLE");
  await grantBootstrapAccess(db);
 });
 await migrator.$executeRawUnsafe('CREATE TABLE _prisma_migrations(id text)');
 await migrator.$executeRawUnsafe('CREATE TABLE privilege_probe(id int)');
 await grantRuntimeAccess(migrator);
 await runtime.$executeRawUnsafe('INSERT INTO privilege_probe VALUES(1)');
 assert.equal((await runtime.$queryRawUnsafe('SELECT count(*)::int AS count FROM privilege_probe'))[0].count,1);
 for(const sql of ['TRUNCATE privilege_probe','CREATE TABLE forbidden_probe(id int)','SELECT * FROM _prisma_migrations'])await assert.rejects(runtime.$executeRawUnsafe(sql));
 await migrator.$executeRawUnsafe('CREATE TABLE future_privilege_probe(id int)');
 await runtime.$executeRawUnsafe('INSERT INTO future_privilege_probe VALUES(1)');
 const [role]=await runtime.$queryRawUnsafe("SELECT rolsuper,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname=current_user");
 assert.equal(role.rolsuper,false);assert.equal(role.rolcreatedb,false);assert.equal(role.rolcreaterole,false);
 console.log('Nonsuperuser bootstrap, owner-set default privileges and runtime least-privilege regression passed.');
}finally{await Promise.all([admin.$disconnect(),migrator.$disconnect(),runtime.$disconnect()]);}
