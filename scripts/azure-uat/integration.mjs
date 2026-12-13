import {spawnSync} from 'node:child_process';
const base=new URL(process.env.CI_DISPOSABLE_PG_URL ?? '');
if(process.env.CI!=='true' || base.hostname!=='127.0.0.1' || base.port!=='5433' || base.pathname!=='/postgres')throw new Error('Use only the disposable CI PostgreSQL service on127.0.0.1:5433.');
const matrix=[
 ['activityos_identity_test','identity-workspaces.e2e-spec.ts'],
 ['activityos_setup_staff_test','organization-setup-staff.e2e-spec.ts'],
 ['activityos_parent_test','parent-portal.e2e-spec.ts'],
 ['activityos_family_test','family-guardians.e2e-spec.ts'],
 ['activityos_booking_notifications_test','booking-notifications.e2e-spec.ts','family-notifications.e2e-spec.ts'],
 ['activityos_session_notifications_test','session-notifications.e2e-spec.ts'],
 ['activityos_reminders_test','class-reminders.e2e-spec.ts']
];
function run(cmd,args,env){const r=spawnSync(cmd,args,{env:{...process.env,...env},stdio:'inherit'});if(r.status!==0)throw new Error('Isolated integration gate failed.');}
for(const [database,...tests]of matrix){
 run('psql',[base.href,'-v','ON_ERROR_STOP=1','-c',`CREATE DATABASE ${database}`]);
 const url=new URL(base);url.pathname='/'+database;
 const env={DATABASE_URL:url.href,NODE_ENV:'test',GUARDIAN_MAIL_MODE:'fixture'};
 run('pnpm',['exec','prisma','migrate','deploy'],env);
 // Synthetic fixtures only, on named ephemeral DBs. Never seed the cloud UAT or local DB.
 run('pnpm',['exec','tsx','prisma/seed.ts'],env);
 run('pnpm',['--filter','@activityos/api','exec','jest','--config','./test/jest-integration.json','--runInBand','--runTestsByPath',...tests.map(t=>'test/'+t)],env);
}
