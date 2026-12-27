import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {Miniflare} from 'miniflare';
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'staff-expiry-'));const OP='http://127.0.0.1:8890',PUB='https://asoboon.github.io';
const SECRET='synthetic-session-key-not-for-production-32',HOST='synthetic-host-key-not-for-production-32',ADMIN='synthetic-admin-key-not-for-production-32',KEY='synthetic-device-key-not-for-production-32';
// Test-only virtual clock. Production modules unchanged; persist only synthetic SQLite state.
for(const f of ['worker.mjs','staff-registry.mjs','rules.mjs']){let s=fs.readFileSync('src/'+f,'utf8');s=s.replaceAll('Date.now()', '(globalThis.Date.now()+__TEST_OFFSET__)');fs.writeFileSync(path.join(temp,f),s)}
const mk=offset=>{for(const f of ['worker.mjs','staff-registry.mjs','rules.mjs']){let s=fs.readFileSync('src/'+f,'utf8').replaceAll('Date.now()', '(globalThis.Date.now()+'+offset+')');fs.writeFileSync(path.join(temp,f),s)}return new Miniflare({host:'127.0.0.1',port:8890,modules:true,scriptPath:path.join(temp,'worker.mjs'),modulesRoot:temp,modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-07-30',durableObjects:{GAMES:{className:'JankenRoom',useSQLite:true},STAFF_REGISTRY:{className:'StaffRegistry',useSQLite:true}},durableObjectsPersist:path.join(temp,'db'),bindings:{MODE:'LAB',LIVE_ENABLED:'true',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SECRET,HOST_ACCESS_SECRET:HOST,STAFF_DEVICE_ENABLED:'true',STAFF_DEVICE_REQUIRED:'true',STAFF_DEVICE_KEY:KEY,STAFF_DEVICE_ADMIN_SECRET:ADMIN}})};
let mf=mk(0),n=0;
async function call(a,{token,cookie,body={},status=200,method='POST'}={}){const r=await mf.dispatchFetch(OP+'/api/'+a,{method,headers:{Origin:OP,...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(body)}:{})});assert.equal(r.status,status,a);n++;return {x:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
async function clock(offset){await mf.dispose();mf=mk(offset)}
try{
 let a=(await call('device-admin-login',{body:{secret:ADMIN}})).cookie;
 const issue=async label=>new URL((await call('device-admin-invite',{cookie:a,body:{label}})).x.link).hash.split('=')[1];
 const first=await issue('first'),expired=await issue('expired');
 const d=(await call('device-enroll',{body:{invite:first}})).cookie;
 const s=await call('session',{cookie:d,body:{role:'host'}});
 await clock(16*60000);await call('device-enroll',{body:{invite:expired},status:401});await call('device-admin-list',{cookie:a,method:'GET',status:401});
 await clock(5*3600000);await call('snapshot',{token:s.x.token,cookie:d,method:'GET',status:401});const renew=await call('session',{cookie:d+'; '+s.cookie,body:{role:'host'}});assert.notEqual(renew.x.token,s.x.token);
 await clock(24*3600000);await call('snapshot',{token:renew.x.token,cookie:d,method:'GET',status:401});await call('session',{cookie:d,body:{role:'host'}});
 await clock(29*86400000);await call('session',{cookie:d,body:{role:'host'}});
 await clock(30*86400000+60000);await call('session',{cookie:d,body:{role:'host'},status:401});
 console.log('PASS',n,'clock-shift requests; 15min invite/admin expiry, 4h rotating operation session, JST next day same device, day29 permitted, day30 denied');
}finally{await mf.dispose();fs.rmSync(temp,{recursive:true,force:true})}
