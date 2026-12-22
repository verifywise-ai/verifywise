import {login, call} from './lib.mjs';
const ED=await login('ext-editorb@audit.test');
const x=await call(ED,'POST','/api/extensions/risk-import/import',{csvData:[{risk_name:''}]}); console.log(x.s, x.b);
