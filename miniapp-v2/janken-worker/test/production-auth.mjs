import assert from 'node:assert/strict';import {createHmac} from 'node:crypto';import {Miniflare} from 'miniflare';
const OP='http://127.0.0.1:8873',PUB='https://asoboon.github.io',SECRET='local-synthetic-session-key-not-production-32',HOST='local-synthetic-host-key-not-production-32';
const mf=new Miniflare({host:'127.0.0.1',port:8873,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:'2026-07-30',durableObjects:{GAMES:{className:'JankenRoom',useSQLite:true}},bindings:{MODE:'PROD',LIVE_ENABLED:'true',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:SECRET,HOST_ACCESS_SECRET:HOST,LIFF_CHANNEL_ID:'2009884613'},outboundService:async r=>{const p=new URLSearchParams(await r.text());if(new URL(r.url).origin!=='https://api.line.me'||p.get('id_token')!=='test-synthetic-valid-token'||p.get('client_id')!=='2009884613')return Response.json({error:'bad'},{status:400});return Response.json({iss:'https://access.line.me',sub:'U'+'a'.repeat(32),aud:'2009884613',exp:Math.floor(Date.now()/1000)+3600})}});
let requests=0;async function call(a,{origin=PUB,token,body={},status=200,method='POST'}={}){let r=await mf.dispatchFetch(OP+'/api/'+a,{method,headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(body)}:{})});let x=await r.json();assert.equal(r.status,status,JSON.stringify(x));requests++;return x}
try{
 await call('session',{body:{testId:'lab-only'},status:401});
 await call('session',{origin:'https://evil.invalid',body:{idToken:'test-synthetic-valid-token'},status:403});
 await call('session',{body:{role:'host',secret:HOST},status:401});
 await call('session',{origin:OP,body:{role:'host'},status:401});
 const grant=createHmac('sha256',HOST).update('asoboon-janken-staff-link-v1').digest('base64url');
 const authRes=await mf.dispatchFetch(OP+'/api/session',{method:'POST',headers:{Origin:OP,'Content-Type':'application/json'},body:JSON.stringify({role:'host',grant})});assert.equal(authRes.status,200);const host=(await authRes.json()).token;const cookie=authRes.headers.get('set-cookie').split(';')[0];assert(authRes.headers.get('set-cookie').includes('HttpOnly'));
 const resumed=await mf.dispatchFetch(OP+'/api/session',{method:'POST',headers:{Origin:OP,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({role:'host'})});assert.equal(resumed.status,200);assert.equal((await resumed.json()).token,host);
 const player=(await call('session',{body:{idToken:'test-synthetic-valid-token'}})).token;
 const op=await call('open',{origin:OP,token:host,body:{seq:0,commandId:crypto.randomUUID(),hands:['rock','scissors','rock']}});assert(!('hands' in op));assert(!op.nonce);assert.equal(op.revealed.length,0);
 await call('snapshot',{token:host,method:'GET',status:401});await call('snapshot',{origin:OP,token:player,method:'GET',status:401});
 await call('enter',{token:player,body:{game:1,hands:['rock','rock','paper']},status:400});
 await call('enter',{token:player,body:{game:1,hands:['rock','scissors','paper']}});
 const {ticket}=await call('ticket',{token:player});let headers={Origin:PUB,Upgrade:'websocket','Sec-WebSocket-Protocol':'janken-v1, tkt-'+ticket};let w=await mf.dispatchFetch(OP+'/api/ws',{headers});assert.equal(w.status,101);w.webSocket.accept();let r=await mf.dispatchFetch(OP+'/api/ws',{headers});assert.equal(r.status,401);w.webSocket.close(1000,'done');
 const x=await call('snapshot',{token:player,method:'GET'});assert.equal(x.player.picks.length,3);assert(!('prizes' in x));assert.equal(x.revealed.length,0);
 console.log('PASS production auth, denied fake users, wrong role/origin, no hidden hand, one-use ticket, unique hands',requests);
}finally{await mf.dispose()}
