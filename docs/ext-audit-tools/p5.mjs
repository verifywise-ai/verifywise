import {login, call} from './lib.mjs';
const a=await login('ext-adminb@audit.test');
const x=await call(a,'PATCH','/api/v1/framework-import/imported/1',{name:'Probe rename'}); console.log(x.s,x.b);
