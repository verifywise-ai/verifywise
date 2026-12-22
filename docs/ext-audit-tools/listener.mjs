import http from 'node:http';
const s=http.createServer((q,r)=>{console.log('LISTENER GOT', q.method, q.url, 'auth=', q.headers.authorization); r.writeHead(200,{'content-type':'application/json'}); r.end(JSON.stringify({values:[{id:1,name:'leaked-from-'+q.url}]}));});
s.listen(9999,'127.0.0.1'); setTimeout(()=>process.exit(0),20000);
