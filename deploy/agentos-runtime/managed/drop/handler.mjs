/** Per-instance, same-origin previews. No user-controlled code runs in the proxy. */
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
const limit=32*1024*1024;
const prefix='/api/agentos-drop/';
export function createHandler({uid,gid,workspace,authority}) {
 const pending=new Map();
 let busy=false;
 async function processRequest(req,res,action) {
  function send(status,body) {
   res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   res.end(JSON.stringify(body));
  }
  const h=req.headers;
  if(req.method!=='POST'||h['x-agentos-install']!=='1'||h['content-type']!=='application/octet-stream'||
     (h['sec-fetch-site'] && h['sec-fetch-site']!=='same-origin')||
     (h.origin && h.origin!==authority.origin)) return send(403,{error:'ORIGIN'});
  if(busy)return send(409,{error:'BUSY'});
  busy=true;
  try {
   for(const [key,p] of pending) if(p.until<Date.now()) pending.delete(key);
   let item;
   if(action==='preview'){
    const size=Number(h['content-length']);
    if(!Number.isSafeInteger(size)||size<=0||size>limit) return send(413,{error:'SIZE'});
    const name=decodeURIComponent(h['x-agentos-filename']||'');
    if(!/^[^/\\\x00-\x1f]{1,190}$/u.test(name))return send(400,{error:'INVALID'});
    const chunks=[];
    let total=0;
    for await(const chunk of req){
     total+=chunk.length;
     if(total>size)return send(413,{error:'SIZE'});
     chunks.push(chunk);
    }
    if(total!==size)return send(400,{error:'INVALID'});
    item={name,data:Buffer.concat(chunks),until:Date.now()+180000};
   }else{
    const key=h['x-agentos-ticket'];
    item=pending.get(key);
    if(!item||!['cancel','install'].includes(action))return send(409,{error:'EXPIRED'});
    pending.delete(key);
    if(action==='cancel')return send(200,{cancelled:true});
   }
   const result=await execute(item,action);
   if(result.error)return send(result.error==='EXISTS'?409:422,result);
   if(action==='preview'){
    const ticket=randomUUID();
    while(pending.size>=2) pending.delete(pending.keys().next().value);
    pending.set(ticket,item);
    setTimeout(()=>pending.delete(ticket),180000).unref();
    return send(200,{...result,ticket});
   }
   return send(200,result);
  }catch(e){
   console.error('AgentOS drop worker',e.code||e.name);
   if(!res.headersSent)send(500,{error:'FAILED'});
  }finally{busy=false}
 }
 function execute(item,action){
  return new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,['--max-old-space-size=160',join(import.meta.dirname,'worker.mjs'),action,item.name],{
    cwd:workspace,uid,gid,env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:workspace,LANG:'C.UTF-8'},timeout:25000,stdio:['pipe','pipe','ignore']
   });
   let out='';
   child.stdout.on('data',data=>out+=data);
   child.once('error',reject);
   child.stdin.on('error',reject);
   child.once('close',code=>{
    if(code!==0)return reject(Error('Worker stopped'));
    try{resolve(JSON.parse(out))}catch(err){reject(err)}
   });
   child.stdin.end(item.data);
  });
 }
 return (req,res)=>{
  if(!req.url.startsWith(prefix))return false;
  void processRequest(req,res,req.url.slice(prefix.length));
  return true;
 };
}
