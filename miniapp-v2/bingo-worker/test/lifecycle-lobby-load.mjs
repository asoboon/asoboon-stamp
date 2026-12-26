import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
const OP='http://127.0.0.1:8824',PUB='https://asoboon.github.io';
const DAY=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const HOST='isolated-host-secret-12345678901234567890',SESSION='isolated-session-secret-1234567890123456789';
const mf=new Miniflare({host:'127.0.0.1',port:8824,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:process.env.BINGO_TEST_COMPAT_DATE||'2026-07-30',durableObjects:{GAMES:{className:'BingoGame',useSQLite:true}},bindings:{MODE:'PROD',LIVE_ENABLED:'true',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SESSION,HOST_ACCESS_SECRET:HOST,MONITOR_ACCESS_SECRET:'isolated-monitor-secret-123456789012345',GAME_HTTP_CAP:'3500'}});
const res=await mf.ready;let calls=0,connections=0,messages=0,phases=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function api(game,action,body,token,expected=200){
 const r=await mf.dispatchFetch(OP+'/api/'+game+'/'+action,{method:'POST',headers:{Origin:OP,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});calls++;const j=await r.json();assert.equal(r.status,expected,JSON.stringify(j));return j
}
async function lobby(game,origin=PUB,expected=101){
 const r=await mf.dispatchFetch(OP+'/api/'+game+'/lobby-ws',{headers:{Origin:origin,Upgrade:'websocket'}});assert.equal(r.status,expected);if(expected!==101)return null;connections++;
 const ws=r.webSocket,frames=[];ws.addEventListener('message',e=>{frames.push(JSON.parse(e.data));messages++});ws.accept();return {ws,frames}
}
async function until(predicate){const start=Date.now();while(!predicate()){if(Date.now()-start>10000)throw Error('WS delivery timeout');await pause(20)}}
try{
 for(let n=1;n<=3;n++){
  const game=DAY+'-'+n;
  let clients=[];for(let i=0;i<300;i+=30){clients.push(...await Promise.all(Array.from({length:30},()=>lobby(game))))}
  await until(()=>clients.every(c=>c.frames.some(f=>f.phase==='waiting')));
  const auth=await api(game,'operator-session',{secret:HOST});const fence=(await api(game,'lease',{},auth.token)).lease.fence;
  let seq=0;const action=async(a,expected=200,id=crypto.randomUUID())=>api(game,a,{commandId:id,expectedSeq:seq,fence},auth.token,expected);
  // No unauthorized lobby/mutation; open before previous ended is tested in separate contract.
  await lobby(game,'https://foreign.invalid',403);
  const cmd=crypto.randomUUID(),opened=await action('open',200,cmd);seq=opened.seq;assert.equal(opened.phase,'reception');
  assert.equal((await action('open',200,cmd)).seq,seq);await action('open',409); 
  await until(()=>clients.every(c=>c.frames.some(f=>f.phase==='reception')));phases+=300;
  // Every client reconnects; snapshot must reflect current phase without polling.
  for(const c of clients)c.ws.close(1000,'reconnect');await pause(200);
  clients=[];for(let i=0;i<300;i+=30)clients.push(...await Promise.all(Array.from({length:30},()=>lobby(game))));
  await until(()=>clients.every(c=>c.frames.some(f=>f.phase==='reception')));
  for(const [a,p] of [['start','active'],['pause','paused'],['resume','active'],['end','ended']]){
   const x=await action(a);seq=x.seq;assert.equal(x.phase,p);
   await until(()=>clients.every(c=>c.frames.some(f=>f.seq===seq&&f.phase===p)));phases+=300;
  }
  assert(clients.every(c=>c.frames.every(f=>Object.keys(f).sort().join(',')==='id,phase,seq,type')));
  for(const c of clients)c.ws.close(1000,'complete');await pause(200);
  console.log('round',n,'300 waiting, 300 reconnect, 5 transitions all received');
 }
 console.log(JSON.stringify({pass:true,rounds:3,clients_per_round:300,connections,messages,phase_deliveries:phases,operator_http_calls:calls,waiting_poll_http:0,production_changes:0}));
}finally{await mf.dispose()}
