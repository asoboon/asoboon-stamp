import assert from 'node:assert/strict';import {Miniflare} from 'miniflare';import {createHmac} from 'node:crypto';
const OP='http://127.0.0.1:8891',PUB='https://asoboon.github.io',SESSION='local-synthetic-session-key-not-production-32',HOST='local-synthetic-host-key-not-production-32',PIN='7391';
const mf=new Miniflare({host:'127.0.0.1',port:8891,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-07-30',durableObjects:{GAMES:{className:'JankenRoom',useSQLite:true}},bindings:{MODE:'LAB',LIVE_ENABLED:'true',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SESSION,HOST_ACCESS_SECRET:HOST,STAFF_PIN:PIN}});
let n=0;async function call(a,{origin=OP,ip='192.0.2.1',cookie,token,body={},status=200,method='POST'}={}){const r=await mf.dispatchFetch(OP+'/api/'+a,{method,headers:{Origin:origin,'CF-Connecting-IP':ip,...(cookie?{Cookie:cookie}:{}),...(token?{Authorization:'Bearer '+token}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(body)}:{})});assert.equal(r.status,status,a+': '+r.status);n++;return {x:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],setCookie:r.headers.get('set-cookie')}}
const login=(pin,ip,status=200)=>call('session',{ip,body:{role:'host',pin},status});
try{
 await call('session',{body:{role:'host'},status:401});await call('session',{origin:PUB,body:{role:'host',pin:PIN},status:401});await call('session',{origin:'https://evil.invalid',body:{role:'host',pin:PIN},status:403});
 const s=await login(PIN,'192.0.2.1');assert(s.setCookie.includes('HttpOnly'));assert(s.setCookie.includes('SameSite=Strict'));assert(s.setCookie.includes('Max-Age=14400'));assert(s.x.expiresAt-Date.now()<=4*3600000);
 assert.equal((await call('session',{cookie:s.cookie,body:{role:'host'}})).x.token,s.x.token);
 await call('snapshot',{method:'GET',token:s.x.token});
 for(let i=0;i<5;i++)await login('0000','192.0.2.2',401);
 await login('0000','192.0.2.2',429);await login(PIN,'192.0.2.2',429);
 await login(PIN,'192.0.2.3'); // Other IP not blocked by local IP cap.
 for(let i=0;i<15;i++)await login('0000','192.0.2.'+(10+i),401);
 await login('0000','192.0.2.99',429);await login(PIN,'192.0.2.99',429); // distributed-hour ceiling, no valid-code oracle.
 const grant=createHmac('sha256',HOST).update('asoboon-janken-staff-link-v1').digest('base64url');
 const legacy=(await call('session',{body:{role:'host',grant}})).x.token;await call('snapshot',{token:legacy,method:'GET'});
 const p=(await call('session',{origin:PUB,body:{testId:'synthetic-player'}})).x.token;
 const before=(await call('status',{origin:PUB,method:'GET'})).x;assert.equal(before.id,0);
 const game=(await call('open',{token:s.x.token,body:{seq:0,commandId:crypto.randomUUID(),hand:'rock'}})).x;assert.equal(game.id,1);
 await call('enter',{origin:PUB,token:p,body:{game:1,hand:'paper'}});
 console.log('PASS',n,'requests: PIN, no unauthenticated/cross-origin access, cookie reuse, per-IP and global cap, legacy fallback, customer game preserved');
}finally{await mf.dispose()}
