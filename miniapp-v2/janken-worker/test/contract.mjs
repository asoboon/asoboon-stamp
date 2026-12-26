import assert from 'node:assert/strict';import {Miniflare} from 'miniflare';import {evaluate,HANDS,outcome} from '../src/rules.mjs';
const OP='http://127.0.0.1:8871',PUB='https://asoboon.github.io',SECRET='local-synthetic-session-key-not-production-32',HOST='local-synthetic-host-key-not-production-32';
const cfg={host:'127.0.0.1',port:8871,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-07-30',durableObjects:{GAMES:{className:'JankenRoom',useSQLite:true}},bindings:{MODE:'LAB',LIVE_ENABLED:'false',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SECRET,HOST_ACCESS_SECRET:HOST,LIFF_CHANNEL_ID:'2009884613'}};
const mf=new Miniflare(cfg);let n=0,seq=0;
async function api(action,{role='player',token,body,method='POST',status=200}={}){const res=await mf.dispatchFetch(OP+'/api/'+action,{method,headers:{Origin:role==='host'?OP:PUB,...(token?{Authorization:'Bearer '+token}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(body||{})}:{})});const x=await res.json();assert.equal(res.status,status,action+' '+JSON.stringify(x));n++;return x}
async function socket(token,role='player'){let p='janken-v1';if(token)p+=', tkt-'+(await api('ticket',{token,role})).ticket;const r=await mf.dispatchFetch(OP+'/api/ws',{headers:{Origin:role==='host'?OP:PUB,Upgrade:'websocket','Sec-WebSocket-Protocol':p}});assert.equal(r.status,101);const ws=r.webSocket;const states=[];ws.addEventListener('message',e=>states.push(JSON.parse(e.data).state));ws.accept();return {ws,states}}
async function batch(xs,fn){let out=[];for(let i=0;i<xs.length;i+=30)out.push(...await Promise.all(xs.slice(i,i+30).map((v,j)=>fn(v,i+j))));return out}
const command=async(act,token,other={},status=200)=>{const x=await api(act,{role:'host',token,body:{commandId:crypto.randomUUID(),seq,...other},status});if(status===200)seq=x.seq;return x}
try{
 assert.equal(outcome('rock','scissors'),'win');assert.equal(outcome('paper','rock'),'win');assert.equal(outcome('scissors','paper'),'win');
 assert.equal(evaluate(['rock','rock','paper'],['rock','rock']).prize,'win');
 assert.equal(evaluate(['scissors','scissors','scissors'],['rock','rock','rock']).prize,'win');
 assert.equal(evaluate(['scissors','rock','scissors'],['rock','rock','rock']).prize,'loss');
 assert.equal(evaluate(['scissors','paper','rock'],['rock','scissors','rock']).prize,'draw');
 const H=(await api('session',{role:'host',body:{role:'host',secret:HOST}})).token;
 await api('session',{role:'host',body:{role:'host',secret:'wrong'},status:401});const host=await socket(H,'host');const wall=await socket(null,'player');
 const users=await batch(Array.from({length:300},(_,i)=>i),i=>api('session',{body:{testId:'test-player-'+i}}).then(x=>x.token));
 const permutations=HANDS.flatMap(a=>HANDS.filter(b=>b!==a).map(b=>[a,b,HANDS.find(c=>c!==a&&c!==b)]));const allPicks=Array.from({length:300},(_,i)=>permutations[i%6]);
 const sockets=await batch(users,u=>socket(u));
 let prizes=0;
 for(let g=1;g<=3;g++){
  const open=await command('open',H,{hands:['rock','scissors','rock']});assert.equal(open.id,g);assert.equal(open.phase,'open');assert(!('hands' in open));assert(!open.nonce);
  await command('open',H,{hands:['paper','paper','paper']},409);
  const E=await batch(users,(token,i)=>api('enter',{token,body:{game:g,hands:allPicks[i]}}));
  assert.equal(new Set(E.map(x=>x.player.code)).size,300);await new Promise(r=>setTimeout(r,850));assert(wall.states.some(x=>x.id===g&&x.phase==='open'&&x.entries===300));let one=await api('enter',{token:users[0],body:{game:g,hands:allPicks[0]}});assert.equal(E[0].player.code,one.player.code);
  await api('enter',{token:users[0],body:{game:g,hands:['paper','scissors','rock']},status:409});await api('enter',{token:users[0],body:{game:g,hands:['rock','rock','paper']},status:400});
  await api('reveal',{token:users[0],body:{seq,commandId:crypto.randomUUID()},status:403});
  await command('lock',H);await api('enter',{token:users[0],body:{game:g,hands:['paper','scissors','rock']},status:409});
  for(let i=0;i<3;i++)await command('reveal',H);
  const snapshots=await batch(users,token=>api('snapshot',{token,method:'GET'}));
  for(let i=0;i<300;i++){assert.equal(snapshots[i].player.prize,evaluate(allPicks[i],['rock','scissors','rock']).prize);assert.equal(snapshots[i].player.game,g);assert(!('prizes' in snapshots[i]));assert(snapshots[i].nonce)}
  assert.deepEqual(Object.fromEntries(['win','draw','loss'].map(k=>[k,snapshots.filter(x=>x.player.prize===k).length])),{win:200,draw:50,loss:50});for(const s of snapshots){await command('claim',H,{code:s.player.code});prizes++}
  await command('claim',H,{code:snapshots[0].player.code},409);
  assert.equal((await api('snapshot',{token:users[0],method:'GET'})).player.claimed,true);
  console.log('GAME',g,'300 participants, 300 claims, 3 reveals');
 }
 await command('open',H,{hands:['rock','paper','scissors']},409);
 await new Promise(r=>setTimeout(r,200));for(let i=0;i<300;i++){const s=sockets[i].states;assert(s.some(x=>x.id===3&&x.phase==='ended'&&x.player?.claimed));assert(s.every(x=>!('prizes' in x)));sockets[i].ws.close(1000,'done')}
 wall.ws.close(1000,'done');host.ws.close(1000,'done');console.log('PASS',JSON.stringify({games:3,players:900,prizes,requests:n,ws:300,streaks:true,duplicateRejected:true}));
}finally{await mf.dispose()}
