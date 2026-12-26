const reply=(x,s=200,headers={})=>Response.json(x,{status:s,headers:{'Cache-Control':'no-store',...headers}});
const error=(status,code)=>{throw Object.assign(new Error(code),{status})}
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const ticketHash=async t=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t)));
const ticketValue=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const rnd=n=>{const v=new Uint32Array(1);const top=2**32-(2**32%n);do{crypto.getRandomValues(v)}while(v[0]>=top);return v[0]%n}
function card(){const cols=[];for(let j=0;j<5;j++){const a=Array.from({length:15},(_,i)=>j*15+i+1);for(let i=0;i<5;i++){const k=i+rnd(15-i);[a[i],a[k]]=[a[k],a[i]]}cols.push(a.slice(0,5))}const c=Array.from({length:25},(_,i)=>cols[i%5][Math.floor(i/5)]);c[12]=0;return c}
function won(c,m){let s=new Set(m);return [[0,6],[4,4],...[0,1,2,3,4].flatMap(i=>[[i,5],[5*i,1]])].some(([i,d])=>[0,1,2,3,4].every(j=>s.has(c[i+d*j])))}
const schema=[
"CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS players(sub TEXT PRIMARY KEY,who TEXT UNIQUE NOT NULL,card TEXT NOT NULL,marks TEXT NOT NULL,prize TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,kind TEXT NOT NULL,data TEXT NOT NULL,ts INTEGER NOT NULL)",
"CREATE TABLE IF NOT EXISTS commands(id TEXT PRIMARY KEY,response TEXT NOT NULL,act TEXT NOT NULL,actor TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS counters(k TEXT PRIMARY KEY,v INTEGER NOT NULL)",
"CREATE TABLE IF NOT EXISTS ws_tickets(hash TEXT PRIMARY KEY,auth TEXT NOT NULL,origin TEXT NOT NULL,expires_at INTEGER NOT NULL)",
"CREATE INDEX IF NOT EXISTS ws_ticket_expiry ON ws_tickets(expires_at)"
];
export class Game{
 constructor(ctx,env){this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;this.measure={queries:0,read:0,written:0};this.instanceId=crypto.randomUUID();ctx.blockConcurrencyWhile(async()=>{for(const s of schema)this.run(s);this.run("INSERT OR IGNORE INTO meta(k,v) VALUES ('phase','waiting'),('draws','[]'),('seq','0'),('lease','null')");ctx.setWebSocketAutoResponse?.(new WebSocketRequestResponsePair('ping','pong'))})}
 run(...a){const c=this.sql.exec(...a);const rows=c.toArray();this.measure.queries++;this.measure.read+=c.rowsRead||0;this.measure.written+=c.rowsWritten||0;return {toArray:()=>rows}}
 all(...a){return this.run(...a).toArray()}
 get(...a){return this.all(...a)[0]}
 meta(k){return this.get("SELECT v FROM meta WHERE k=?",k)?.v}
 set(k,v){this.run("UPDATE meta SET v=? WHERE k=?",String(v),k)}
 count(k,n=1){this.run("INSERT INTO counters(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=v+excluded.v",k,n)}
 public(id){return {id,phase:this.meta('phase'),seq:Number(this.meta('seq')),h:JSON.parse(this.meta('draws')),remaining:75-JSON.parse(this.meta('draws')).length}}
 snapshot(id,a){const s=this.public(id);s.player=null;if(a.role==='player'){const p=this.get("SELECT who,card,marks,prize FROM players WHERE sub=?",a.sub);if(p)s.player={who:p.who,card:JSON.parse(p.card),marks:JSON.parse(p.marks),prize:p.prize}}
 if(a.role==='host'){s.players=Object.fromEntries(this.all("SELECT who,prize FROM players").map(p=>[p.who,p.prize]));const l=JSON.parse(this.meta('lease'));if(l&&l.sid===a.sid&&l.until>Date.now())s.lease={fence:l.fence,until:l.until}}
 return s}
 event(kind,data){const seq=Number(this.meta('seq'))+1;this.set('seq',seq);const ts=Date.now();this.run("INSERT INTO events(seq,kind,data,ts) VALUES(?,?,?,?)",seq,kind,JSON.stringify(data),ts);return {type:'event',seq,kind,data,ts}}
 broadcast(frames){if(!frames.length)return;let sent=0;for(const ws of this.ctx.getWebSockets())for(const f of frames){try{if(ws.deserializeAttachment()?.role==='lobby'){if(f.kind==='phase'){ws.send(JSON.stringify({type:'lobby',id:ws.deserializeAttachment().game,seq:f.seq,phase:f.data.phase}));sent++}continue}if(ws.deserializeAttachment()?.exp<=Date.now()){ws.close(1008,'session expired');break}ws.send(JSON.stringify(f));sent++}catch{}}this.count('ws_out',sent)}
 personal(id,sub){let sent=0;for(const ws of this.ctx.getWebSockets()){const a=ws.deserializeAttachment();if(a&&(a.role==='host'||a.sub===sub)){try{if(a.exp<=Date.now()){ws.close(1008,'session expired');continue}ws.send(JSON.stringify({type:'snapshot',state:this.snapshot(id,a)}));sent++}catch{}}}this.count('ws_out',sent)}
 guard(a,x){const l=JSON.parse(this.meta('lease'));if(a.role!=='host'||!l||l.sid!==a.sid||l.until<=Date.now()||x.fence!==l.fence)error(409,'host_lease')}
 recordBudget(){const n=Number(this.get("SELECT v FROM counters WHERE k='http'")?.v||0);if(n>=Number(this.env.GAME_HTTP_CAP||3500))error(429,'game_budget');this.count('http')}
 async fetch(r){const u=new URL(r.url),id=r.headers.get('x-bingo-game'),action=u.pathname.split('/').at(-1);let a;try{
 if(action==='consume-host-link'){if(r.method!=='POST')error(405,'method');const v=await r.json();if(typeof v.grant!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(v.grant))error(401,'auth');const hash=await ticketHash(v.grant);this.ctx.storage.transactionSync(()=>{const t=this.get('SELECT origin,expires_at FROM ws_tickets WHERE hash=?',hash);if(!t||t.origin!=='host-link'||t.expires_at<=Date.now())error(401,'auth');this.run('DELETE FROM ws_tickets WHERE hash=?',hash)});await this.ctx.storage.sync();return reply({ok:true})}
 if(action==='session-budget'){if(r.method!=='POST')error(405,'method');const n=Number(this.get("SELECT v FROM counters WHERE k='auth_requests'")?.v||0);if(n>=600)error(429,'auth_budget');this.count('auth_requests');return reply({ok:true})}
 if(action==='lobby-ws'){
  if(r.method!=='GET'||r.headers.get('Upgrade')?.toLowerCase()!=='websocket')error(426,'upgrade');
  const count=this.ctx.getWebSockets('lobby').length;
  if(count>=320)error(429,'connection_limit');
  const n=Number(this.get("SELECT v FROM counters WHERE k='lobby_connect'")?.v||0);if(n>=1300)error(429,'game_budget');
  const pair=new WebSocketPair();this.ctx.acceptWebSocket(pair[1],['lobby']);pair[1].serializeAttachment({role:'lobby',game:id});
  this.count('lobby_connect');pair[1].send(JSON.stringify({type:'lobby',id,seq:Number(this.meta('seq')),phase:this.meta('phase')}));
  return new Response(null,{status:101,webSocket:pair[0]})
 }
 if(action==='ws'){
  const raw=r.headers.get('x-bingo-ticket')||'',origin=r.headers.get('x-bingo-origin');if(!/^[A-Za-z0-9_-]{43}$/.test(raw)||!origin)error(401,'ticket');
  const hash=await ticketHash(raw);this.ctx.storage.transactionSync(()=>{const t=this.get('SELECT auth,origin,expires_at FROM ws_tickets WHERE hash=?',hash);if(!t||t.origin!==origin||t.expires_at<=Date.now())error(401,'ticket');a=JSON.parse(t.auth);this.run('DELETE FROM ws_tickets WHERE hash=?',hash);});
  if(!a?.sid||a.exp<=Date.now())error(401,'session')
 }else a=JSON.parse(r.headers.get('x-bingo-auth')||'null');
 if(!a?.sid||a.exp<=Date.now())error(401,'auth');if(action==='phasecheck')return reply({phase:this.meta('phase'),seq:Number(this.meta('seq'))});if(action==='metrics'){if(a.role!=='host'||this.env.MODE!=='LAB')error(403,'role');return reply({counters:Object.fromEntries(this.all('SELECT k,v FROM counters').map(x=>[x.k,x.v])),players:Number(this.get('SELECT count(*) AS n FROM players').n),events:Number(this.get('SELECT count(*) AS n FROM events').n),sql_instance:{...this.measure,database_bytes:this.sql.databaseSize,instance_id:this.instanceId}})}
 this.recordBudget();
 if(action==='host-link'){if(r.method!=='POST'||a.role!=='host')error(403,'role');const token=ticketValue(),hash=await ticketHash(token),end=Math.min(Date.now()+600000,a.exp);this.ctx.storage.transactionSync(()=>{this.run('DELETE FROM ws_tickets WHERE expires_at<=?',Date.now());this.run('INSERT INTO ws_tickets(hash,auth,origin,expires_at) VALUES(?,?,?,?)',hash,'{}','host-link',end)});await this.ctx.storage.sync();return reply({grant:token,expiresAt:end})}
 if(action==='ticket'){if(r.method!=='POST')error(405,'method');const origin=r.headers.get('x-bingo-origin');if(!origin||origin!==a.origin)error(403,'origin');const token=ticketValue(),hash=await ticketHash(token),end=Math.min(Date.now()+30000,a.exp);if(end<=Date.now())error(401,'session');
 this.ctx.storage.transactionSync(()=>{this.run('DELETE FROM ws_tickets WHERE expires_at<=?',Date.now());this.run('INSERT INTO ws_tickets(hash,auth,origin,expires_at) VALUES(?,?,?,?)',hash,JSON.stringify(a),origin,end);this.count('tickets')});await this.ctx.storage.sync();return reply({ticket:token,expiresAt:end})}
 if(action==='ws'){
 if(r.method!=='GET'||r.headers.get('Upgrade')?.toLowerCase()!=='websocket')error(426,'upgrade');
 if(this.ctx.getWebSockets().length-this.ctx.getWebSockets('lobby').length>=320)error(429,'connection_limit');
 const pair=new WebSocketPair();const client=pair[0],server=pair[1];this.ctx.acceptWebSocket(server);server.serializeAttachment(a);this.count('ws_connect');
 const last=Number(u.searchParams.get('last'));if(u.searchParams.has('last')&&Number.isSafeInteger(last)&&last>=0&&last<=Number(this.meta('seq'))){const rows=this.all('SELECT seq,kind,data,ts FROM events WHERE seq>? ORDER BY seq',last);for(const e of rows){server.send(JSON.stringify({type:'event',...e,data:JSON.parse(e.data)}));this.count('ws_out')}}
 server.send(JSON.stringify({type:'snapshot',state:this.snapshot(id,a)}));this.count('ws_out');return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'bingo-v1'}})}
 if(action==='snapshot'&&r.method==='GET')return reply(this.snapshot(id,a));
 if(r.method!=='POST')error(405,'method');let txt=await r.text();if(txt.length>8192)error(413,'body');const x=txt?JSON.parse(txt):{};
 let events=[],personal=null,result;
 this.ctx.storage.transactionSync(()=>{
 const phase=this.meta('phase'),h=JSON.parse(this.meta('draws'));
 if(action==='enter'){if(a.role!=='player')error(403,'role');if(!this.get('SELECT sub FROM players WHERE sub=?',a.sub)){if(phase!=='reception'||id.slice(0,10)!==r.headers.get('x-bingo-today'))error(409,'reception_closed');if(Number(this.get('SELECT count(*) AS n FROM players').n)>=300)error(429,'full');this.run('INSERT INTO players(sub,who,card,marks,prize) VALUES(?,?,?,?,?)',a.sub,crypto.randomUUID(),JSON.stringify(card()),'[0]','進行中');this.count('entries')}result=this.snapshot(id,a);return}
 if(action==='mark'){if(a.role!=='player')error(403,'role');if(phase!=='active')error(409,'not_active');const p=this.get('SELECT * FROM players WHERE sub=?',a.sub);if(!p||!Array.isArray(x.marks)||x.marks.length>25||x.marks.some(n=>!Number.isInteger(n)))error(400,'marks');const c=JSON.parse(p.card),m=[...new Set([...JSON.parse(p.marks),...x.marks.filter(n=>h.includes(n)&&c.includes(n))])];const prize=p.prize==='進行中'&&won(c,m)?'未引換':p.prize;if(JSON.stringify(m)!==p.marks||prize!==p.prize){this.run('UPDATE players SET marks=?,prize=? WHERE sub=?',JSON.stringify(m),prize,a.sub);this.count('marks');if(prize!==p.prize)personal=a.sub}result=this.snapshot(id,a);return}
 if(action==='host'||action==='lease'){if(a.role!=='host')error(403,'role');const old=JSON.parse(this.meta('lease'));if(old&&old.sid!==a.sid&&old.until>Date.now())error(409,'host_busy');const lease={sid:a.sid,fence:old?.sid===a.sid?old.fence:crypto.randomUUID(),until:Date.now()+1200000};this.set('lease',JSON.stringify(lease));result=this.snapshot(id,a);return}
 if(action==='release'){this.guard(a,x);this.set('lease','null');result=this.snapshot(id,a);return}
 const key=x.commandId;if(typeof key!=='string'||!/^[\w-]{8,100}$/.test(key))error(400,'command_id');this.guard(a,x);const old=this.get('SELECT response,act,actor FROM commands WHERE id=?',key);if(old){if(old.act!==action||old.actor!==a.sid)error(409,'command_collision');result=this.snapshot(id,a);return}
 if(['open','start','pause','resume','draw','end','import'].includes(action)&&(!Number.isSafeInteger(x.expectedSeq)||x.expectedSeq!==Number(this.meta('seq'))))error(409,'stale_sequence');
 if(action==='open'){if(phase!=='waiting'||id.slice(0,10)!==r.headers.get('x-bingo-today'))error(409,'phase');this.set('phase','reception');events.push(this.event('phase',{phase:'reception'}))}
 else if(action==='start'){if(phase!=='reception'||id.slice(0,10)!==r.headers.get('x-bingo-today'))error(409,'phase');this.set('phase','active');events.push(this.event('phase',{phase:'active'}))}
 else if(action==='pause'){if(phase!=='active')error(409,'phase');this.set('phase','paused');events.push(this.event('phase',{phase:'paused'}))}
 else if(action==='resume'){if(phase!=='paused')error(409,'phase');this.set('phase','active');events.push(this.event('phase',{phase:'active'}))}
 else if(action==='end'){if(!['reception','active','paused'].includes(phase))error(409,'phase');this.set('phase','ended');events.push(this.event('phase',{phase:'ended'}))}
 else if(action==='draw'||action==='import'){if(phase!=='active')error(409,'phase');if(action==='draw'&&h.length===75)error(409,'exhausted');const left=Array.from({length:75},(_,i)=>i+1).filter(n=>!h.includes(n));const add=action==='draw'?[left[rnd(left.length)]]:x.add;if(action==='import'&&(JSON.stringify(x.base)!==JSON.stringify(h)||!Array.isArray(add)||!add.length||add.length>75||new Set(add).size!==add.length||add.some(n=>!Number.isInteger(n)||!left.includes(n))))error(409,'history_conflict');for(const n of add){h.push(n);events.push(this.event('draw',{number:n}))}this.set('draws',JSON.stringify(h));this.count('draws',add.length)}
 else if(action==='claim'){const p=this.get('SELECT * FROM players WHERE who=?',x.who);if(!p||p.prize!=='未引換'||!won(JSON.parse(p.card),JSON.parse(p.marks)))error(409,'not_claimable');this.run("UPDATE players SET prize='引換済' WHERE who=?",x.who);this.count('claims');personal=p.sub}
 else error(404,'action');
 result=this.snapshot(id,a);this.run('INSERT INTO commands(id,response,act,actor) VALUES(?,?,?,?)',key,JSON.stringify(result),action,a.sid);
 });await this.ctx.storage.sync();this.broadcast(events);if(personal)this.personal(id,personal);return reply(result);
 }catch(e){return reply({error:e.status?e.message:'request_failed'},e.status||400,e.status===429?{'Retry-After':'60'}:undefined)}
 }
 webSocketMessage(ws,msg){if(msg==='ping'){try{ws.send('pong')}catch{}return}try{ws.close(1008,'read only')}catch{}}
}

