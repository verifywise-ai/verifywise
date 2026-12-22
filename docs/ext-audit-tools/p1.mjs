import {tokens, call} from './lib.mjs';
const t = await tokens();
const roles=['editor','reviewer','auditor'];
console.log('== catalog list per role');
for (const r of ['admin',...roles,'adminB']) { const x=await call(t[r],'GET','/api/extensions'); console.log(r, x.s, x.b.slice(0,80)); }
console.log('== admin-only catalog writes by non-admins (azure-ai-foundry, mlflow)');
for (const r of roles) for (const [m,p,b] of [['POST','/api/extensions/model-lifecycle/enable',{}],['POST','/api/extensions/jira-assets/disable'],['PATCH','/api/extensions/mlflow/configuration',{configuration:{}}],['POST','/api/extensions/mlflow/test-connection',{configuration:{tracking_server_url:'http://127.0.0.1:9'}}]]) { const x=await call(t[r],m,p,b); console.log(r,m,p,x.s,x.b.slice(0,90)); }
console.log('== gate: disabled extensions (org1)');
for (const p of ['/api/extensions/slack/oauth/workspaces','/api/extensions/mlflow/models','/api/extensions/azure-ai-foundry/models','/api/extensions/model-lifecycle/config','/api/extensions/risk-import/template','/api/extensions/dataset-bulk-upload/upload','/api/extensions/jira-incidents/config','/api/extensions/jira-incidents/links?incident_ids=1']) { const x=await call(t.admin, p.endsWith('upload')?'POST':'GET', p); console.log(p,x.s,x.b.slice(0,90)); }
console.log('== enabled extensions as roles (jira-assets, framework-import)');
for (const r of ['admin',...roles]) for (const p of ['/api/extensions/jira-assets/config','/api/extensions/jira-assets/use-cases','/api/extensions/jira-assets/sync/history','/api/v1/framework-import/imported']) { const x=await call(t[r],'GET',p); console.log(r,p,x.s,x.b.slice(0,120)); }
