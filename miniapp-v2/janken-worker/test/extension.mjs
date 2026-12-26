import assert from 'node:assert/strict';import {Miniflare} from 'miniflare';import {evaluateSequential,HANDS,outcome} from '../src/rules.mjs';
const OP='http://127.0.0.1:8873',PUB='https://asoboon.github.io',SECRET='local-synthetic-session-key-not-production-32',HOST='local-synthetic-host-key-not-production-32';
const cfg={host:'127.0.0.1',port:8873,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-07-30',durableObjects:{GAMES:{className:'JankenRoom',useSQLite:true}},bindings:{MODE:'LAB',LIVE_ENABLED:'false',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SECRET,HOST_ACCESS_SECRET:HOST,LIFF_CHANNEL_ID:'2009884613'}};
const mf=new Miniflare(cfg);let n=0,seq=0;
async function api(action,{role='player',token,body,method='POST',status=200}={}){const res=await mf.dispatchFetch(OP+'/api/'+action,{method,headers:{Origin:role==='host'?OP:PUB,...(token?{Authorization:'Bearer '+token}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(body||{})}:{})});const x=await res.json();assert.equal(res.status,status,action+' '+JSON.stringify(x));n++;return x}
const command=async(act,token,other={},status=200)=>{const x=await api(act,{role:'host',token,body:{commandId:crypto.randomUUID(),seq,...other},status});if(status===200)seq=x.seq;return x}
try{
 const H=(await api('session',{role:'host',body:{role:'host',secret:HOST}})).token;
 const P=(await api('session',{body:{testId:'one-staff-test'}})).token;
 const records=[];
 for(let g=1;g<=12;g++){
  const opened=await command('open',H,{hand:'rock'});assert.equal(opened.id,g);
  const entered=await api('enter',{token:P,body:{game:g,hand:'paper'}});assert(!('code' in entered.player));
  await command('lock',H);const end=await command('reveal',H,{stage:0});assert.equal(end.phase,'ended');assert.equal(end.canOpen,true);assert.deepEqual(end.prizes,[]);
  const snap=await api('snapshot',{token:P,method:'GET'});assert.equal(snap.player.prize,'win');assert(!('claimed' in snap.player));records.push(g);
 }
 const final=await api('snapshot',{token:P,method:'GET'});assert.deepEqual(final.history.map(x=>x.game),records.slice(-10).reverse());
 assert(final.history.every(x=>!('code' in x)&&!('claimed' in x)));
 // Consume the existing request budget, not a tournament-count limit. The host may finish an active game even when player calls reach the protected limit.
 const active=await command('open',H,{hand:'rock'});assert.equal(active.id,13);
 let rejected=false;for(let i=0;i<7500;i++){const r=await mf.dispatchFetch(OP+'/api/snapshot',{headers:{Origin:PUB,Authorization:'Bearer '+P}});if(r.status===429){rejected=true;break}assert.equal(r.status,200);await r.text()}
 assert(rejected);await command('lock',H);const ended=await command('reveal',H,{stage:0});assert.equal(ended.phase,'ended');assert.equal(ended.canOpen,false);await command('open',H,{hand:'rock'},429);
 console.log('PASS 13 games, no fixed daily tournament cap, no redemption records, bounded result history, existing usage caps and host finish reserve');
}finally{await mf.dispose()}
