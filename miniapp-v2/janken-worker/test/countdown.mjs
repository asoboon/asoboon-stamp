import assert from 'node:assert/strict';import {Miniflare} from 'miniflare';import {evaluateSequential,HANDS,outcome} from '../src/rules.mjs';
const OP='http://127.0.0.1:8876',PUB='https://asoboon.github.io',SECRET='local-synthetic-session-key-not-production-32',HOST='local-synthetic-host-key-not-production-32';
const cfg={host:'127.0.0.1',port:8876,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-07-30',durableObjects:{GAMES:{className:'JankenRoom',useSQLite:true}},bindings:{MODE:'LAB',LIVE_ENABLED:'false',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SECRET,HOST_ACCESS_SECRET:HOST,LIFF_CHANNEL_ID:'2009884613'}};
const mf=new Miniflare(cfg);let n=0,seq=0;
async function api(action,{role='player',token,body,method='POST',status=200}={}){const res=await mf.dispatchFetch(OP+'/api/'+action,{method,headers:{Origin:role==='host'?OP:PUB,...(token?{Authorization:'Bearer '+token}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(body||{})}:{})});const x=await res.json();assert.equal(res.status,status,action+' '+JSON.stringify(x));n++;return x}
const command=async(act,token,other={},status=200)=>{const x=await api(act,{role:'host',token,body:{commandId:crypto.randomUUID(),seq,...other},status});if(status===200)seq=x.seq;return x}
try{
 const H=(await api('session',{role:'host',body:{role:'host',secret:HOST}})).token;
 const P=(await api('session',{body:{testId:'timed-test'}})).token, late=(await api('session',{body:{testId:'late-test'}})).token;
 const open=await command('open',H,{hand:'rock',durationMinutes:1});assert(open.closesAt-open.serverNow>58000);assert.equal(open.phase,'open');
 await api('enter',{token:P,body:{game:1,hand:'scissors'}});
 const wait=open.closesAt-Date.now()+2000;await new Promise(r=>setTimeout(r,Math.max(0,wait)));
 let snap=await api('snapshot',{role:'host',token:H,method:'GET'});for(let i=0;i<8&&snap.phase==='open';i++){await new Promise(r=>setTimeout(r,500));snap=await api('snapshot',{role:'host',token:H,method:'GET'})}assert.equal(snap.phase,'locked');assert.equal(snap.closesAt,null);seq=snap.seq;
 await api('enter',{token:late,body:{game:1,hand:'rock'},status:409});
 const result=await command('reveal',H,{stage:0});assert.equal(result.phase,'ended');assert.equal((await api('snapshot',{token:P,method:'GET'})).player.prize,'loss');
 const next=await command('open',H,{hand:'rock',durationMinutes:1});assert(next.closesAt);const early=await command('lock',H);assert.equal(early.closesAt,null);assert.equal(early.phase,'locked');await command('reveal',H,{stage:0});
 console.log('PASS timed close from alarm, late entry blocked, manual early close, award unchanged');
}finally{await mf.dispose()}
