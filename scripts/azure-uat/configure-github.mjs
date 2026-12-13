import {spawnSync} from 'node:child_process';
const repo='techmoran/activityos';
const checks=['Tests and types','Secret scan','Infrastructure checks','Linux images and vulnerability scan'];
const environment={
 deployment_branch_policy:{protected_branches:false,custom_branch_policies:true},
 wait_timer:0,prevent_self_review:false,
 reviewers:[]
};
const protection={
 required_status_checks:{strict:true,contexts:checks},enforce_admins:true,
 required_pull_request_reviews:{dismiss_stale_reviews:true,require_code_owner_reviews:false,required_approving_review_count:0},
 restrictions:null,required_linear_history:true,allow_force_pushes:false,allow_deletions:false,required_conversation_resolution:true
};
if(process.argv[2]!=='--apply'){
 console.log(JSON.stringify({repository:repo,environment:'uat',mainProtection:protection,notes:['Apply only after the CI workflow is published. PRs and passing required checks remain mandatory; no second-person review is required.','The UAT environment requires a techmoran approval before deployment. The sole maintainer may approve their own test deployment.','No settings changed in preview mode.']},null,2));
}else{
 if(process.env.UAT_CONFIGURE_GITHUB_APPROVED!=='true')throw new Error('Explicit repository-settings approval required.');
 const call=(method,path,body)=>{
  const args=['api','--method',method,path,...(body?['--input','-']:[])];const r=spawnSync('gh',args,{input:body?JSON.stringify(body):undefined,encoding:'utf8'});if(r.status!==0)throw new Error('GitHub settings operation failed; do not weaken controls to continue.');return r.stdout?JSON.parse(r.stdout):{};
 };
 const workflow=call('GET',`repos/${repo}/actions/workflows/ci.yml`);if(workflow.state!=='active')throw new Error('Publish and verify CI before enabling required checks.');
 const user=call('GET','users/techmoran');environment.reviewers=[{type:'User',id:user.id}];
 call('PUT',`repos/${repo}/environments/uat`,environment);
 const current=call('GET',`repos/${repo}/environments/uat/deployment-branch-policies`);
 if(!current.branch_policies?.some(x=>x.name==='main'))call('POST',`repos/${repo}/environments/uat/deployment-branch-policies`,{name:'main',type:'branch'});
 call('PUT',`repos/${repo}/branches/main/protection`,protection);
 console.log('Applied main/uat controls. Read settings back independently before enabling OIDC deployment.');
}
