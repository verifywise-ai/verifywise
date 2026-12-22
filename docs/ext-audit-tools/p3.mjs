import {login} from './lib.mjs';
const a=await login('ext-adminb@audit.test');
for (const k of ['azure-ai-foundry','mlflow']) { const j=await (await fetch('http://localhost:3000/api/extensions/'+k,{headers:{authorization:'Bearer '+a}})).json(); console.log(k,'configuration=',JSON.stringify(j.data.configuration),'\nenablement=',JSON.stringify(j.data.enablement)); }
const j=await (await fetch('http://localhost:3000/api/extensions',{headers:{authorization:'Bearer '+a}})).json(); const az=j.data.find(x=>x.key==='azure-ai-foundry'); console.log('LIST enablement=',JSON.stringify(az.enablement));
