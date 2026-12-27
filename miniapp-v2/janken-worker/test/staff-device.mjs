import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {Miniflare} from 'miniflare';
const OP='http://127.0.0.1:8879',PUB='https://asoboon.github.io';
const SECRET='synthetic-session-key-not-for-production-32',HOST='synthetic-host-key-not-for-production-32',ADMIN='synthetic-admin-key-not-for-production-32',KEY='synthetic-device-key-not-for-production-32';
const transitional=process.argv.includes('--transition');
const mf=new Miniflare({host:'127.0.0.1',port:8879,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-07-30',durableObjects:{GAMES:{className:'JankenRoom',useSQLite:true},STAFF_REGISTRY:{className:'StaffRegistry',useSQLite:true}},bindings:{MODE:'LAB',LIVE_ENABLED:'true',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SECRET,HOST_ACCESS_SECRET:HOST,STAFF_DEVICE_ENABLED:'true',STAFF_DEVICE_REQUIRED:transitional?'false':'true',STAFF_DEVICE_KEY:KEY,STAFF_DEVICE_ADMIN_SECRET:ADMIN}});
let n=0;
async function call(a,{origin=OP,token,cookie,body={},status=200,method='POST'}={}){const r=await mf.dispatchFetch(OP+'/api/'+a,{method,headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(body)}:{})});const x=await r.json();assert.equal(r.status,status,a+': '+JSON.stringify(x));n++;return {x,cookie:r.headers.get('set-cookie')?.split(';')[0],setCookie:r.headers.get('set-cookie')}}
try{
 const grant=createHmac('sha256',HOST).update('asoboon-janken-staff-link-v1').digest('base64url');
 await call('session',{body:{role:'host'},status:401});
 if(transitional){const legacy=await call('session',{body:{role:'host',grant}});await call('snapshot',{token:legacy.x.token,method:'GET'});await call('session',{cookie:legacy.cookie,body:{role:'host'}})}else await call('session',{body:{role:'host',grant},status:401});
 await call('device-admin-login',{origin:PUB,body:{secret:ADMIN},status:403});
 await call('device-admin-login',{body:{secret:'wrong'},status:401});
 for(let i=0;i<19;i++)await call('device-admin-login',{body:{secret:'wrong'},status:401});
 await call('device-admin-login',{body:{secret:'wrong'},status:429});
 await call('device-admin-list',{method:'GET',status:401});
 const admin=(await call('device-admin-login',{body:{secret:ADMIN}})).cookie;
 let x=(await call('device-admin-list',{method:'GET',cookie:admin})).x;assert.equal(x.devices.length,0);
 async function enroll(name){const invite=(await call('device-admin-invite',{cookie:admin,body:{label:name}})).x;const raw=new URL(invite.link).hash.split('=')[1];assert(invite.expiresAt-Date.now()<=900000);const e=await call('device-enroll',{body:{invite:raw}});assert(e.setCookie.includes('HttpOnly'));assert(e.setCookie.includes('SameSite=Strict'));assert(e.setCookie.includes('Max-Age=2592000'));assert(e.x.expiresAt-Date.now()<=30*86400000);await call('device-enroll',{body:{invite:raw},status:401});return e.cookie}
 const d1=await enroll('受付タブレット（試験）'),d2=await enroll('運営PC（試験）');
 x=(await call('device-admin-list',{cookie:admin,method:'GET'})).x;assert.equal(x.devices.length,2);assert(x.devices.every(d=>!('hash' in d)));
 const s1=await call('session',{cookie:d1,body:{role:'host'}}),s2=await call('session',{cookie:d2,body:{role:'host'}});
 assert(s1.setCookie.includes('Max-Age=14400'));assert(s1.x.expiresAt-Date.now()<=14400000);
 const same=await call('session',{cookie:d1+'; '+s1.cookie,body:{role:'host'}});assert.equal(same.x.token,s1.x.token);
 const fresh=await call('session',{cookie:d1,body:{role:'host'}});assert.equal(fresh.x.role,'host');
 await call('snapshot',{token:s1.x.token,method:'GET',status:401});await call('snapshot',{token:s1.x.token,cookie:d2,method:'GET',status:401});
 await call('snapshot',{token:s1.x.token,cookie:d1,method:'GET'});
 const {ticket}=(await call('ticket',{token:s1.x.token,cookie:d1})).x;
 const ws=await mf.dispatchFetch(OP+'/api/ws',{headers:{Origin:OP,Upgrade:'websocket','Sec-WebSocket-Protocol':'janken-v1, tkt-'+ticket}});assert.equal(ws.status,101);ws.webSocket.accept();
 const first=x.devices.find(d=>d.label.startsWith('受付'));
 const rev=(await call('device-admin-revoke',{cookie:admin,body:{id:first.id}})).x;assert.equal(rev.connectionsClosed,true);assert.equal(rev.closedCount,1);
 await call('session',{cookie:d1+'; '+s1.cookie,body:{role:'host'},status:401});await call('snapshot',{token:s1.x.token,cookie:d1,method:'GET',status:401});await call('open',{token:s1.x.token,cookie:d1,body:{hand:'rock',seq:0,commandId:crypto.randomUUID()},status:401});
 await call('snapshot',{token:s2.x.token,cookie:d2,method:'GET'});
 const p=(await call('session',{origin:PUB,body:{testId:'synthetic-only'}})).x.token;
 const before=(await call('status',{origin:PUB,method:'GET'})).x;assert.equal(before.id,0);
 const op=(await call('open',{token:s2.x.token,cookie:d2,body:{hand:'rock',seq:0,commandId:crypto.randomUUID()}})).x;assert.equal(op.id,1);
 await call('enter',{origin:PUB,token:p,body:{game:1,hand:'paper'}});
 await call('device-admin-logout',{cookie:admin,body:{}}); // Browser deletes cookie; subsequent request omits it.
 await call('device-admin-list',{method:'GET',status:401});
 console.log('PASS',n,'requests; new device, same-day refresh, one-use invite, immediate revoke including socket, copied session rejected, separate device and customer game preserved');
}finally{await mf.dispose()}
