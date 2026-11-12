#!/usr/bin/env node
/** Dry-run only. No apply mode; all database reads use a READ ONLY transaction. */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
const validate = (ok, message) => { if (!ok) throw new Error(`PLAN_VALIDATION: ${message}`); };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function planCompatibility(client, plan) {
  validate(plan && uuid.test(plan.organizationId), 'An explicit organization UUID is required.');
  validate(Array.isArray(plan.mappings) && plan.mappings.length <= 100, 'Supply 0–100 explicit directional mappings.');
  const org = plan.organizationId.toLowerCase();
  const seen = new Set();
  for (const item of plan.mappings) {
    validate(uuid.test(item.sourceClassGroupId) && uuid.test(item.destinationClassGroupId), 'Every mapping needs explicit source and destination UUIDs.');
    validate(['ENABLE','DISABLE'].includes(item.intent), 'Every mapping needs ENABLE or DISABLE intent.');
    const key = `${item.sourceClassGroupId.toLowerCase()}:${item.destinationClassGroupId.toLowerCase()}`;
    validate(!seen.has(key), 'Duplicate directional mapping in plan.'); seen.add(key);
  }
  return client.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const [identity] = await tx.$queryRaw`SELECT current_database() AS database, current_schema() AS schema, current_setting('server_version') AS version`;
    validate(typeof plan.expectedDatabase === 'string' && identity.database === plan.expectedDatabase, 'Database identity does not match the explicit plan target.');
    validate(identity.schema === 'public' && identity.version.startsWith('17.'), 'Expected PostgreSQL 17 / public.');
    const organization = await tx.organization.findFirst({ where: { id: org }, select: { id:true,name:true } });
    validate(organization, 'Organization not found.');
    const groups = await tx.classGroup.findMany({ where:{organizationId:org}, select:{id:true,name:true,status:true}, orderBy:{id:'asc'}, take:501 });
    validate(groups.length <= 500, 'Narrow provisioning scope; organization exceeds the 500-group planning bound.');
    const [schema] = await tx.$queryRaw`SELECT to_regclass('public.class_group_make_up_compatibilities') IS NOT NULL AS ready`;
    const proposedChanges = [];
    for (const item of plan.mappings) {
      const source = groups.find(g=>g.id===item.sourceClassGroupId.toLowerCase());
      const destination = groups.find(g=>g.id===item.destinationClassGroupId.toLowerCase());
      validate(source && destination, 'A mapping references a missing or out-of-organization class group.');
      const existing = schema.ready ? await tx.$queryRaw`SELECT id,enabled,updated_at::text AS "updatedAt" FROM class_group_make_up_compatibilities WHERE organization_id=${org}::uuid AND source_class_group_id=${source.id}::uuid AND destination_class_group_id=${destination.id}::uuid` : [];
      const old = existing[0], enabled = item.intent === 'ENABLE';
      const action = old ? old.enabled === enabled ? 'NOOP' : enabled ? 'ENABLE_EXISTING' : 'DISABLE_EXISTING' : enabled ? 'INSERT_DIRECTION' : 'NOOP';
      proposedChanges.push({source,destination,intent:item.intent,action,existingId:old?.id??null,expectedExistingEnabled:old?.enabled??null,expectedExistingUpdatedAt:old?.updatedAt??null,reverseAction:action==='INSERT_DIRECTION'?'DISABLE_INSERTED_DIRECTION':action==='NOOP'?'NONE':old.enabled?'ENABLE_EXISTING':'DISABLE_EXISTING',warning:enabled && destination.status!=='ACTIVE'?'Inactive destinations remain ineligible for booking.':null});
    }
    return {dryRun:true,database:identity,organization,migrationRequired:!schema.ready,administratorApprovalRequired:true,mappingDecisionsRequired:plan.mappings.length===0,groups,proposedChanges,notes:['No writes performed.','A direction does not imply its reverse.','Review exact IDs and expected prior state before any separately authorized execution.','Reverse by disabling/restoring prior enabled state; never delete mapping history.']};
  }, {isolationLevel:'RepeatableRead'});
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  const client = new PrismaClient();
  try {
    validate(process.argv.length===3, 'Usage: node scripts/stage7c-compatibility-plan.mjs PLAN.json (dry run only).');
    const result = await planCompatibility(client, JSON.parse(readFileSync(process.argv[2],'utf8')));
    console.log(JSON.stringify(result,null,2));
  } catch(e) {
    console.error(e instanceof Error && e.message.startsWith('PLAN_VALIDATION:') ? e.message : 'Planning failed; verify connection, schema and input. No writes were made.');
    process.exitCode=1;
  } finally { await client.$disconnect(); }
}
