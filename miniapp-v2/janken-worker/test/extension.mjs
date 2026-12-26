import assert from 'node:assert/strict';import {Miniflare} from 'miniflare';import {evaluateSequential,HANDS,outcome} from '../src/rules.mjs';
const OP='http://127.0.0.1:8873',PUB='https://asoboon.github.io',SECRET='local-synthetic-session-key-not-production-32',HOST='local-synthetic-host-key-not-production-32';
const cfg={host:'127.0.0.1',port:8873,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-07-30',durableObjects:{GAMES:{className:'JankenRoom',useSQLite:true}},bindings:{MODE:'LAB',LIVE_ENABLED:'false',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SECRET,HOST_ACCESS_SECRET:HOST,LIFF_CHANNEL_ID:'2009884613'}};
const mf=new Miniflare(cfg);let n=0,seq=0;
async function api(action,{role='player',token,body,method='POST',status=200}={}){const res=await mf.dispatchFetch(OP+'/api/'+action,{method,headers:{Origin:role==='host'?OP:PUB,...(token?{Authorization:'Bearer '+token}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(body||{})}:{})});const x=await res.json();assert.equal(res.status,status,action+' '+JSON.stringify(x));n++;return x}
const command=async(act,token,other={},status=200)=>{const x=await api(act,{role:'host',token,body:{commandId:crypto.randomUUID(),seq,...other},status});if(status===200)seq=x.seq;return x}
try{
 const H=(await api('session',{role:'host',body:{role:'host',secret:HOST}})).token;
 const P=(await api('session',{body:{testId:'one-staff-test'}})).token;
 const today=new Date(Date.now()+32400000).toISOString().slice(0,10);
 const max=today==='2026-12-26'?6:3,records=[];
 for(let g=1;g<=max;g++){
  const opened=await command('open',H,{hands:['rock','paper','scissors']});assert.equal(opened.id,g);
  const entered=await api('enter',{token:P,body:{game:g,hand:'paper'}});
  await command('lock',H);const end=await command('reveal',H,{stage:0});assert.equal(end.phase,'ended');assert.equal(end.maxGames,g>=3?max:3);
  const snap=await api('snapshot',{token:P,method:'GET'});assert.equal(snap.player.prize,'win');records.push({game:g,code:entered.player.code});
  if(g===1)await command('claim',H,{code:entered.player.code});
 }
 await command('open',H,{hands:['rock','paper','scissors']},409);
 const final=await api('snapshot',{token:P,method:'GET'});assert.equal(final.history.length,max);
 for(const record of records){const row=final.history.find(x=>x.game===record.game);assert.equal(row.code,record.code);assert.equal(row.claimed,record.game===1)}
 console.log('PASS',max,'games; existing records and claims intact; extra games only on authorised date and small-test threshold');
}finally{await mf.dispose()}
