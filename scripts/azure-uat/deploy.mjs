import {assertPostgresCapability} from './database-capability.mjs';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {SUBSCRIPTION,GROUP,PREFIX,assertImage} from '../../ops/azure-uat/guards.mjs';
const mode=process.argv[2];
if(!['foundation-preview','foundation','database-preview','database','bootstrap','release'].includes(mode))throw new Error('Choose foundation-preview|foundation|bootstrap|release.');
if(!['foundation-preview','database-preview'].includes(mode)&&process.env.UAT_DEPLOY_APPROVED!=='true')throw new Error('Explicit hosted-UAT deployment approval is required.');
const run=(args,options={})=>{
 const r=spawnSync('az',args,{encoding:'utf8',maxBuffer:8*1024*1024,...options});
 if(r.status!==0)throw new Error('Azure operation failed; details remain in private operator output. Do not reset or reopen private endpoints.');
 return r.stdout?.trim();
};
const account=JSON.parse(run(['account','show','--query','{id:id,tenantId:tenantId}','-o','json']));if(account.id!==SUBSCRIPTION)throw new Error('Wrong active subscription; no changes made.');
function assertGithubBoundary(){
  const gh=path=>{const p=spawnSync('gh',['api',path],{encoding:'utf8'});if(p.status!==0)throw new Error('GitHub protection cannot be verified; no access granted');return JSON.parse(p.stdout);};
  const environment=gh('repos/techmoran/activityos/environments/uat');
  const policies=gh('repos/techmoran/activityos/environments/uat/deployment-branch-policies').branch_policies;
  const protection=gh('repos/techmoran/activityos/branches/main/protection');
  if(!environment.deployment_branch_policy?.custom_branch_policies||policies?.length!==1||policies[0].name!=='main'||policies[0].type!=='branch')throw new Error('UAT environment must allow only the main branch');
  const reviewers=environment.protection_rules?.find(r=>r.type==='required_reviewers')?.reviewers;
  if(reviewers?.length!==1||reviewers[0].reviewer?.login!=='techmoran')throw new Error('UAT environment requires owner-only deployment approval');
  if(!protection.enforce_admins?.enabled||!protection.required_status_checks?.strict||!protection.required_pull_request_reviews||!Number.isInteger(protection.required_pull_request_reviews.required_approving_review_count))throw new Error('Main branch protections are incomplete');
  for(const name of ['Tests and types','Secret scan','Infrastructure checks','Linux images and vulnerability scan'])if(!protection.required_status_checks.contexts?.includes(name))throw new Error('Missing required CI gate');
  const head=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}),dirty=spawnSync('git',['status','--porcelain=v1'],{encoding:'utf8'});
  const remote=gh('repos/techmoran/activityos/git/ref/heads/main').object.sha;
  if(head.status!==0||dirty.status!==0||dirty.stdout.trim()||head.stdout.trim()!==remote)throw new Error('Infrastructure source must be clean and match reviewed main');
  const runs=gh('repos/techmoran/activityos/actions/workflows/ci.yml/runs?head_sha='+remote+'&event=push&status=success');
  if(!runs.total_count)throw new Error('Current main must pass CI before infrastructure grants deploy access');
}
const dir=mkdtempSync(join(tmpdir(),'activityos-uat-'));
const params=join(dir,'parameters.json');
const parameters=type=>{const r=spawnSync(process.execPath,['scripts/azure-uat/parameters.mjs',type,params],{stdio:'inherit'});if(r.status!==0)throw new Error('Invalid UAT parameters');};
const job=(name)=>{
 const result=JSON.parse(run(['containerapp','job','start','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',name,'-o','json']));
 const execution=result.name;if(!execution)throw new Error('Missing job execution identity');
 for(let i=0;i<120;i++){
  const status=run(['containerapp','job','execution','show','--subscription',SUBSCRIPTION,'-g',GROUP,'--job-name',name,'-n',execution,'--query','properties.status','-o','tsv']);
  if(status==='Succeeded')return;if(['Failed','Stopped','Degraded'].includes(status))throw new Error('Private-network job failed; keep UAT applications stopped.');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5000);
 }
 throw new Error('Private-network job timed out; inspect its state before retry.');
};
try{
 if(mode.startsWith('database')){
  if(mode==='database')assertGithubBoundary();
  const capability=()=>assertPostgresCapability(JSON.parse(run(['postgres','flexible-server','list-skus','--subscription',SUBSCRIPTION,'--location','westus3','-o','json'])));
  capability();parameters('database');
  const args=['deployment','group','what-if','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',PREFIX+'-database-preview','--template-file','infra/database.bicep','--parameters','@'+params,'--result-format','ResourceIdOnly','--no-pretty-print','-o','json'];
  const preview=JSON.parse(run(args));
  if(preview.status!=='Succeeded'||!Array.isArray(preview.changes)||preview.changes.some(c=>!['Create','NoChange','Ignore'].includes(c.changeType)))throw new Error('Database preview must be additive only; no existing resource changes allowed');
  console.log('Verified additive West US3 database preview: '+preview.changes.filter(c=>c.changeType==='Create').length+' creates; West US2 resources retained.');
  if(mode==='database'){
   capability();
   run(['deployment','group','create','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',PREFIX+'-database','--template-file','infra/database.bicep','--parameters','@'+params,'--only-show-errors']);
  }
 }else if(mode.startsWith('foundation')){
  if(mode==='foundation')assertGithubBoundary();
  parameters('foundation');
  const preview=JSON.parse(run(['deployment','sub','what-if','--subscription',SUBSCRIPTION,'--location','westus2','--name',PREFIX+'-preview','--template-file','infra/main.bicep','--parameters','@'+params,'--result-format','ResourceIdOnly','--no-pretty-print','-o','json']));
  if(preview.status!=='Succeeded'||!Array.isArray(preview.changes))throw new Error('Infrastructure preview is not verified');
  if(preview.changes.some(x=>['Modify','Delete'].includes(x.changeType))&&process.env.UAT_INFRA_MODIFICATIONS_APPROVED!=='true')throw new Error('Preview modifies existing resources; explicit reviewed infrastructure update required');
  console.log('Verified infrastructure preview: '+preview.changes.length+' resource changes; no application data accessed.');
  if(mode==='foundation')run(['deployment','sub','create','--subscription',SUBSCRIPTION,'--location','westus2','--name',PREFIX+'-foundation','--template-file','infra/main.bicep','--parameters','@'+params,'--only-show-errors']);
 }else if(mode==='bootstrap'){
  assertImage(process.env.UAT_API_IMAGE);parameters('bootstrap');
  run(['deployment','group','create','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',PREFIX+'-bootstrap','--template-file','infra/bootstrap.bicep','--parameters','@'+params,'--only-show-errors']);
  job('job-'+PREFIX+'-init');
  run(['deployment','group','create','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',PREFIX+'-secret-access','--template-file','infra/bootstrap-access.bicep','--only-show-errors']);
  const assignment=run(['deployment','group','show','--subscription',SUBSCRIPTION,'-g',GROUP,'--name',PREFIX+'-database','--query','properties.outputs.endpoints.value.bootstrapSecretsAssignmentId','-o','tsv']);
  if(!assignment.startsWith('/subscriptions/'+SUBSCRIPTION+'/resourceGroups/'+GROUP+'/providers/Microsoft.KeyVault/vaults/kv-'+PREFIX+'/providers/Microsoft.Authorization/roleAssignments/'))throw new Error('Unexpected bootstrap assignment scope');
  run(['role','assignment','delete','--subscription',SUBSCRIPTION,'--ids',assignment]);
  // Delete only this one-use credential-bearing job after verified success.
  run(['containerapp','job','delete','--subscription',SUBSCRIPTION,'-g',GROUP,'-n','job-'+PREFIX+'-init','--yes','--only-show-errors']);
 }else{
  assertImage(process.env.UAT_API_IMAGE);assertImage(process.env.UAT_WEB_IMAGE);
  const expected=process.env.UAT_EXPECTED_COMMIT;
  if(!/^[a-f0-9]{40}$/.test(expected??''))throw new Error('Exact tested commit required');
  const current=spawnSync('gh',['api','repos/techmoran/activityos/git/ref/heads/main','--jq','.object.sha'],{encoding:'utf8'});
  const local=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'});
  if(current.status!==0||current.stdout.trim()!==expected||local.status!==0||local.stdout.trim()!==expected)throw new Error('Stale or unverified release; no writers stopped');
  const dirty=spawnSync('git',['status','--porcelain=v1'],{encoding:'utf8'});
  if(dirty.status!==0||dirty.stdout.trim())throw new Error('Release source must be clean and match the tested commit');
  process.env.UAT_RELEASE_REVISION='r-'+expected.slice(0,12)+'-'+randomBytes(4).toString('hex');
  // Validate all parameters BEFORE stopping a running UAT application.
  parameters('runtime');
  for(const suffix of ['web','api']){
   const name='ca-'+PREFIX+'-'+suffix;
   const apps=JSON.parse(run(['containerapp','list','--subscription',SUBSCRIPTION,'-g',GROUP,'--query',`[?name=='${name}'].name`,'-o','json']));
   if(apps.length){
    const revisions=JSON.parse(run(['containerapp','revision','list','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',name,'--query','[?properties.active].name','-o','json']));
    for(const revision of revisions)run(['containerapp','revision','deactivate','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',name,'--revision',revision]);
   }
  }
  // No application resources are emitted in the migration phase. Incremental mode
  // preserves old, deactivated revisions; migrations never run alongside writers.
  process.env.UAT_DATABASE_READY='false';process.env.UAT_API_ENABLED='false';parameters('runtime');
  run(['deployment','group','create','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',PREFIX+'-migration','--template-file','infra/runtime.bicep','--parameters','@'+params,'--only-show-errors']);
  job('job-'+PREFIX+'-migrate');
  process.env.UAT_DATABASE_READY='true';process.env.UAT_API_ENABLED='true';parameters('runtime');
  run(['deployment','group','create','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',PREFIX+'-release','--template-file','infra/runtime.bicep','--parameters','@'+params,'--only-show-errors']);
  for(const suffix of ['api','web']){
    const name='ca-'+PREFIX+'-'+suffix;
    const revision=run(['containerapp','show','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',name,'--query','properties.latestRevisionName','-o','tsv']);
    if(revision!==name+'--'+process.env.UAT_RELEASE_REVISION)throw new Error('Unexpected release revision');
    run(['containerapp','revision','activate','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',name,'--revision',revision]);
    const active=run(['containerapp','revision','show','--subscription',SUBSCRIPTION,'-g',GROUP,'-n',name,'--revision',revision,'--query','properties.active','-o','tsv']);
    if(active!=='true')throw new Error('Release revision is not active');
  }
 }
 console.log('Completed '+mode+' for isolated UAT only.');
}finally{rmSync(dir,{recursive:true,force:true});}
