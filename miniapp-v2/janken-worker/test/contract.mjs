import assert from 'node:assert/strict';import {Miniflare} from 'miniflare';import {evaluateSequential,HANDS,outcome} from '../src/rules.mjs';
const OP='http://127.0.0.1:8871',PUB='https://asoboon.github.io',SECRET='local-synthetic-session-key-not-production-32',HOST='local-synthetic-host-key-not-production-32';
const cfg={host:'127.0.0.1',port:8871,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-07-30',durableObjects:{GAMES:{className:'JankenRoom',useSQLite:true}},bindings:{MODE:'LAB',LIVE_ENABLED:'false',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SECRET,HOST_ACCESS_SECRET:HOST,LIFF_CHANNEL_ID:'2009884613'}};
const mf=new Miniflare(cfg);let n=0,seq=0;
async function api(action,{role='player',token,body,method='POST',status=200}={}){const res=await mf.dispatchFetch(OP+'/api/'+action,{method,headers:{Origin:role==='host'?OP:PUB,...(token?{Authorization:'Bearer '+token}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(body||{})}:{})});const x=await res.json();assert.equal(res.status,status,action+' '+JSON.stringify(x));n++;return x}
async function socket(token,role='player'){let p='janken-v1';if(token)p+=', tkt-'+(await api('ticket',{token,role})).ticket;const r=await mf.dispatchFetch(OP+'/api/ws',{headers:{Origin:role==='host'?OP:PUB,Upgrade:'websocket','Sec-WebSocket-Protocol':p}});assert.equal(r.status,101);const ws=r.webSocket;const states=[];ws.addEventListener('message',e=>states.push(JSON.parse(e.data).state));ws.accept();return {ws,states}}
async function batch(xs,fn){let out=[];for(let i=0;i<xs.length;i+=30)out.push(...await Promise.all(xs.slice(i,i+30).map((v,j)=>fn(v,i+j))));return out}
const command=async(act,token,other={},status=200)=>{const x=await api(act,{role:'host',token,body:{commandId:crypto.randomUUID(),seq,...other},status});if(status===200)seq=x.seq;return x}
try{
 assert.equal(outcome('rock','scissors'),'win');assert.equal(evaluateSequential(['rock','rock'],['rock','rock']).prize,'win');assert.equal(evaluateSequential(['scissors','scissors','scissors'],['rock','rock','rock']).prize,'win');assert.equal(evaluateSequential(['rock'],['rock','rock'],true).prize,'draw');assert.equal(evaluateSequential(['scissors'],['rock','rock'],true).prize,'loss');
 const H=(await api('session',{role:'host',body:{role:'host',secret:HOST}})).token;const host=await socket(H,'host'),wall=await socket(null);
 const users=await batch(Array.from({length:300},(_,i)=>i),i=>api('session',{body:{testId:'test-player-'+i}}).then(x=>x.token));const sockets=await batch(users,u=>socket(u));
 const plans=[['paper'],['rock','rock'],['scissors','scissors','scissors'],['scissors','rock','scissors'],['rock'],['scissors']];
 let prizes=0;
 for(let g=1;g<=3;g++){
  const open=await command('open',H,{hands:['rock','rock','rock']});assert.equal(open.id,g);assert.equal(open.phase,'open');assert.equal(open.mode,'sequential');assert(!('hands' in open));assert(!open.nonce);
  await command('open',H,{hands:['paper','paper','paper']},409);
  await api('enter',{token:users[0],body:{game:g,hands:['rock','scissors','paper']},status:400});
  const E=await batch(users,(token,i)=>api('enter',{token,body:{game:g,hand:plans[i%6][0]}}));assert.equal(new Set(E.map(x=>x.player.code)).size,300);
  const one=await api('enter',{token:users[0],body:{game:g,hand:'paper'}});assert.equal(E[0].player.code,one.player.code);assert.equal(one.player.picks.length,1);
  await api('enter',{token:users[0],body:{game:g,hand:'rock'},status:409});
  await api('pick',{token:users[1],body:{game:g,stage:1,hand:'rock'},status:409});
  await new Promise(r=>setTimeout(r,850));assert(wall.states.some(x=>x.id===g&&x.phase==='open'&&x.entries===300));
  await command('lock',H);await command('reveal',H,{stage:0});let h=await api('snapshot',{role:'host',token:H,method:'GET'});assert.equal(h.phase,'rescue');assert.equal(h.eligible,250);assert.equal(h.selected,0);
  await api('pick',{token:users[0],body:{game:g,stage:1,hand:'rock'},status:409});
  const indices=users.map((token,i)=>({token,i})).filter(x=>plans[x.i%6].length>1);
  await batch(indices,({token,i})=>api('pick',{token,body:{game:g,stage:1,hand:plans[i%6][1]}}));
  await api('pick',{token:users[1],body:{game:g,stage:1,hand:'rock'}});
  await api('pick',{token:users[1],body:{game:g,stage:1,hand:'paper'},status:409});
  h=await api('snapshot',{role:'host',token:H,method:'GET'});assert.equal(h.selected,150);await command('reveal',H,{stage:1});
  h=await api('snapshot',{role:'host',token:H,method:'GET'});assert.equal(h.phase,'rescue');assert.equal(h.eligible,100);
  await api('pick',{token:users[1],body:{game:g,stage:2,hand:'rock'},status:409});
  await batch(users.map((token,i)=>({token,i})).filter(x=>plans[x.i%6].length>2),({token,i})=>api('pick',{token,body:{game:g,stage:2,hand:plans[i%6][2]}}));
  await command('reveal',H,{stage:2});
  const ss=await batch(users,token=>api('snapshot',{token,method:'GET'}));
  assert.deepEqual(Object.fromEntries(['win','draw','loss'].map(k=>[k,ss.filter(x=>x.player.prize===k).length])),{win:150,draw:50,loss:100});
  for(let i=0;i<300;i++){const p=ss[i].player;assert.equal(p.game,g);assert.equal(p.picks.length,plans[i%6].length);assert(!('prizes' in ss[i]));assert.equal(p.results.length,p.picks.length)}
  for(const s of ss){await command('claim',H,{code:s.player.code});prizes++}
  await command('claim',H,{code:ss[0].player.code},409);
  assert.equal((await api('snapshot',{token:users[0],method:'GET'})).player.claimed,true);
  console.log('GAME',g,'300 entries, 150 win / 50 draw / 100 loss, 300 claims, rescue only eligible');
 }
 await command('open',H,{hands:['rock','paper','scissors']},409);await new Promise(r=>setTimeout(r,100));for(const s of sockets){assert(s.states.some(x=>x.id===3&&x.phase==='ended'&&x.player?.claimed));assert(s.states.every(x=>!('prizes' in x)));s.ws.close(1000,'done')}wall.ws.close(1000,'done');host.ws.close(1000,'done');console.log('PASS',JSON.stringify({games:3,players:900,prizes,requests:n,ws:300,rescue:'one hand per chance',duplicateRejected:true,skippedRescuePreserved:true}));
}finally{await mf.dispose()}
