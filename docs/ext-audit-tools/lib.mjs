export const B = 'http://localhost:3000';
export const users = { admin:'gorkem.cetin@verifywise.ai', editor:'ext-editor@audit.test', reviewer:'ext-reviewer@audit.test', auditor:'ext-auditor@audit.test', adminB:'ext-adminb@audit.test' };
export async function login(email){ const r=await fetch(B+'/api/users/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password:'Verifywise#1'})}); const j=await r.json(); return j.data.token; }
export async function tokens(){ const t={}; for (const [k,e] of Object.entries(users)) t[k]=await login(e); return t; }
export async function call(tok, method, path, body){ const r=await fetch(B+path,{method,headers:{'content-type':'application/json',authorization:'Bearer '+tok},body:body?JSON.stringify(body):undefined}); let txt=await r.text(); return {s:r.status, b:txt.slice(0,300)}; }
