#!/usr/bin/env node
/** Read Git, never stage/commit. Export exact reviewed working-tree bytes, without secrets. */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const root=process.cwd(), manifestPath='docs/stage7c-deployment-source-manifest.json';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trimEnd();
const category=p=>p.startsWith('docs/')?'documentation':/\/(test|e2e)\/|\.test\.|\.spec\./.test(p)?'tests-and-fixtures':p.endsWith('.example')||p==='docker-compose.yml'?'development-configuration-template':/package.json$|pnpm-lock.yaml$|pnpm-workspace.yaml$|tsconfig|next.config|nest-cli/.test(p)?'build-and-dependency-configuration':'deployment-source';
const excluded=p=>p===manifestPath || /(^|\/)(node_modules|\.next|dist|coverage|test-results|playwright-report)(\/|$)/.test(p);
const forbidden=p=>/(^|\/)\.env(\.|$)/.test(p)&&!p.endsWith('.env.example') || /\.(dump|pem|key|p12|log|tsbuildinfo)$/.test(p);
if(process.argv[2]==='verify'){
 const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
 for(const file of manifest.files){if(!existsSync(file.path)||sha(readFileSync(file.path))!==file.sha256)throw Error(`Source mismatch: ${file.path}`);}
 console.log(`Verified ${manifest.files.length} source files against manifest; no files changed.`);
}else if(process.argv[2]==='create'){
 const files=git('ls-files','--cached','--others','--exclude-standard','-z').split('\0').filter(p=>p&&!excluded(p));
 const deleted=files.filter(p=>!existsSync(p));if(deleted.length)throw Error('Explicit deletion review required: '+deleted.join(','));
 for(const p of files)if(forbidden(p))throw Error('Refusing a secret/generated artifact in source manifest: '+p);
 const tracked=new Set(git('ls-files','-z').split('\0')), changed=new Set(git('diff','HEAD','--name-only','-z').split('\0'));
 const inventory=[...new Set(files)].sort().map(p=>{const b=readFileSync(p);return {path:p,sha256:sha(b),bytes:b.length,category:category(p),state:!tracked.has(p)?'untracked-required':changed.has(p)?'modified-required':'tracked',imports:/\.[cm]?[jt]sx?$/.test(p)?[...b.toString().matchAll(/(?:from\s*|require\(\s*)['"]([^'"]+)['"]/g)].map(m=>m[1]):[]};});
 const packages=inventory.filter(f=>f.path.endsWith('package.json')).map(f=>{const p=JSON.parse(readFileSync(f.path,'utf8'));return {path:f.path,name:p.name,dependencies:p.dependencies??{},devDependencies:p.devDependencies??{}};});
 const manifest={version:1,head:git('rev-parse','HEAD'),branch:git('branch','--show-current'),packageManager:JSON.parse(readFileSync('package.json','utf8')).packageManager,nodeVersion:process.version,files:inventory,workspacePackages:packages,excluded:{self:manifestPath,generated:['node_modules/','.next/','dist/','test-results/','*.tsbuildinfo'],localSecrets:['.env','.env.* (except .env.example)','private keys','database dumps'],runtime:'Supply the existing approved connection through environment; never archive credentials.'},verification:['pnpm install --frozen-lockfile --offline --package-import-method=copy','pnpm db:generate (isolated export only)','pnpm --filter @activityos/api build','pnpm --filter @activityos/web build','pnpm --filter @activityos/api test','pnpm --filter @activityos/web test','Explicit isolated PostgreSQL suites and guarded Playwright configuration; never default protected runtime reuse.'],graphNote:'Static import inventory plus package/lockfile dependencies; TypeScript/production builds validate actual resolution. Generated client and test execution environments are not deployment source.'};
 writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n');console.log(`Manifest includes ${inventory.length} files; ${inventory.filter(f=>f.state!=='tracked').length} require reviewed checkpoint inclusion.`);
 const output=process.argv[3];
 if(output){
  if(!path.isAbsolute(output)||existsSync(output))throw Error('Export must be a new, absolute, non-overwriting directory.');
  mkdirSync(output,{recursive:true});const archive=execFileSync('git',['archive','--format=tar','HEAD'],{maxBuffer:64*1024*1024});const extraction=spawnSync('tar',['-xf','-','-C',output],{input:archive});if(extraction.status!==0)throw Error('Clean HEAD extraction failed');
  for(const f of inventory){const target=path.join(output,f.path);mkdirSync(path.dirname(target),{recursive:true});writeFileSync(target,readFileSync(f.path));}
  mkdirSync(path.join(output,'docs'),{recursive:true});writeFileSync(path.join(output,manifestPath),readFileSync(manifestPath));
  console.log('Clean HEAD export plus manifest overlay created. No install/build or Git mutation was performed by this script.');
 }
}else{console.error('Usage: node scripts/stage7c-source-manifest.mjs create [NEW_ABSOLUTE_EXPORT_DIRECTORY] | verify');process.exitCode=1;}
