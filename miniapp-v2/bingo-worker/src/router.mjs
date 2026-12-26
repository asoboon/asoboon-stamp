const te=new TextEncoder();const enc=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const dec=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
async function hmac(secret,x){return new Uint8Array(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',te.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']),te.encode(x)))}
async function issue(secret,obj){const x=enc(te.encode(JSON.stringify(obj)));return x+'.'+enc(await hmac(secret,x))}
async function check(secret,token){try{if(token.length>4096)return null;const [x,sig,...rest]=token.split('.');if(rest.length||!x||!sig)return null;const h=await hmac(secret,x),s=dec(sig);if(h.length!==s.length||h.reduce((n,v,i)=>n|(v^s[i]),0))return null;const a=JSON.parse(new TextDecoder().decode(dec(x)));return a.exp>Date.now()&&['player','host','monitor'].includes(a.role)&&typeof a.sid==='string'?a:null}catch{return null}}
const bearer=r=>/^Bearer [A-Za-z0-9._-]+$/.test(r.headers.get('authorization')||'')?r.headers.get('authorization').slice(7):'';
const cookie=(r,game)=>{const n='bingo_op_'+game.replaceAll('-','_');return (r.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(n+'='))?.slice(n.length+1)||''}
function sameOrigin(r,u,op){const o=r.headers.get('origin');return o===op||(!o&&u.origin===op&&r.method==='GET')}
function cors(res,origin,publicOrigin){if(res.status===101||origin!==publicOrigin)return res;const h=new Headers(res.headers);h.set('Access-Control-Allow-Origin',publicOrigin);h.append('Vary','Origin');h.set('Access-Control-Expose-Headers','Retry-After');return new Response(res.body,{status:res.status,statusText:res.statusText,headers:h})}
function dateNow(){return new Date(Date.now()+9*3600*1000).toISOString().slice(0,10)}
export function rounds(day,env){try{const d=new Date(day+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==day)return 0;const c=JSON.parse(env.CALENDAR_JSON||'{}')[day];return ({closed:0,special:2,holiday:3,weekday:1})[c]??0}catch{return 0}}
async function body(r,max=12288){if(Number(r.headers.get('content-length')||0)>max)throw Error('body_limit');let t=await r.text();if(t.length>max)throw Error('body_limit');return t?JSON.parse(t):{}}
async function secretEqual(expected,supplied,key){if(typeof expected!=='string'||expected.length<32||typeof supplied!=='string'||supplied.length>1024)return false;const a=await hmac(key,expected),b=await hmac(key,supplied);return a.reduce((n,v,i)=>n|(v^b[i]),0)===0}
async function lineIdentity(idToken,env){
 if(typeof idToken!=='string'||idToken.length<20||idToken.length>8192||!env.LIFF_CHANNEL_ID)return null;
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),5000);try{const r=await fetch('https://api.line.me/oauth2/v2.1/verify',{method:'POST',redirect:'manual',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({id_token:idToken,client_id:env.LIFF_CHANNEL_ID}),signal:ctl.signal});if(r.status!==200){console.warn('line_verify_http',r.status);return null}const p=await r.json();if(typeof p.sub!=='string'||!/^U[0-9a-f]{32}$/.test(p.sub)||String(p.aud)!==env.LIFF_CHANNEL_ID||!Number.isFinite(p.exp)||p.exp*1000<=Date.now()||p.iss!=='https://access.line.me'){console.warn('line_verify_claims_invalid');return null}return {role:'player',sub:enc(await hmac(env.SESSION_SECRET,'user:'+p.sub))}}catch(e){console.warn('line_verify_transport',e?.name||'error');return null}finally{clearTimeout(timer)}
}
const PROTOCOL='bingo-v1';
export default {async fetch(r,env){const u=new URL(r.url),origin=r.headers.get('origin'),pub=env.PUBLIC_ORIGIN,op=env.OPERATOR_ORIGIN;const answer=(data,status=200,h={})=>cors(json(data,status,h),origin,pub);const live=env.MODE==='PROD'&&env.LIVE_ENABLED==='true',review=env.MODE==='PROD'&&!live&&env.REVIEW_ENABLED==='true'&&typeof env.REVIEW_ACCESS_SECRET==='string'&&env.REVIEW_ACCESS_SECRET.length>=32&&env.REVIEW_ACCESS_SECRET!==env.SESSION_SECRET&&env.REVIEW_ACCESS_SECRET!==env.HOST_ACCESS_SECRET&&env.REVIEW_ACCESS_SECRET!==env.MONITOR_ACCESS_SECRET,publicTest=review&&Number.isFinite(Date.parse(env.PUBLIC_TEST_UNTIL||''))&&Date.now()<Date.parse(env.PUBLIC_TEST_UNTIL)&&Date.parse(env.PUBLIC_TEST_UNTIL)-Date.now()<=3*3600000,stage=review?(publicTest?'review-public':'review'):'live';
 try{
 if(!pub||!op||u.origin!==op)return answer({error:'origin'},403)
 if(u.pathname==='/health')return answer({ready:live,service:'asoboon-bingo',live,review,publicTest})
 if(r.method==='OPTIONS'){
   const method=r.headers.get('access-control-request-method');const names=(r.headers.get('access-control-request-headers')||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
   if(origin!==pub||!['GET','POST'].includes(method)||names.some(n=>!['authorization','content-type'].includes(n)))return answer({error:'cors'},403);
   return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':pub,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'600','Vary':'Origin'}});
 }
 if(!u.pathname.startsWith('/api/')){
  if(env.ASSETS&&['/','/host','/wall','/index.html'].includes(u.pathname))return env.ASSETS.fetch(new Request(new URL('/index.html',u),r));
  return answer({error:'not_found'},404)
 }
 if((!live&&!review)||!env.SESSION_SECRET||env.SESSION_SECRET.length<32)return answer({error:'bingo_disabled'},503)
 const isPublic=origin===pub,isOperator=sameOrigin(r,u,op);if(!isPublic&&!isOperator)return answer({error:'origin'},403);
 if(u.pathname==='/api/calendar'&&r.method==='GET'){const day=dateNow();return answer({day,rounds:live?3:publicTest?Math.min(1,rounds(day,env)):rounds(day,env),lab:false,live,review,publicTest})}
 const m=u.pathname.match(/^\/api\/(\d{4}-\d{2}-\d{2})-([1-3])\/(session|operator-session|monitor-session|ticket|enter|host|open|start|pause|resume|draw|end|import|claim|mark|lease|release|host-link|snapshot|lobby-ws|ws)$/);if(!m)return answer({error:'not_found'},404)
 const day=m[1],round=Number(m[2]),game=day+'-'+round,action=m[3],today=dateNow();
 if(day>today||day===today&&round>(live?3:publicTest?Math.min(1,rounds(day,env)):rounds(day,env))||!Number.isFinite(Date.parse(day+'T00:00:00Z'))||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)return answer({error:'calendar_closed'},409);
 if(review&&day!==today)return answer({error:'calendar_closed'},409);
 const stub=env.GAMES.getByName(stage+':'+game), internal=new Headers();
 internal.set('x-bingo-game',game);internal.set('x-bingo-today',today);internal.set('x-bingo-origin',isPublic?pub:op);
 const sendInternal=(path,opts={})=>stub.fetch(new Request(new URL(path,u),{...opts,headers:new Headers(internal)}));
 if(action==='lobby-ws'){
  // Only public phase metadata; no player, draw, lease or authentication data.
  if(!(live||publicTest)||day!==today||!isPublic||r.method!=='GET'||r.headers.get('upgrade')?.toLowerCase()!=='websocket'||u.search)return answer({error:'lobby_forbidden'},403);
  internal.set('upgrade','websocket');
  return stub.fetch(new Request(u,{method:'GET',headers:internal}))
 }
 if(['session','operator-session','monitor-session'].includes(action)){
  if(r.method!=='POST')return answer({error:'method'},405);
  if(action==='session'&&!isPublic||action!=='session'&&!isOperator)return answer({error:'role_origin'},403)
  let x;try{x=await body(r)}catch{return answer({error:'bad_request'},400)}
  let a,transfer=null;
  if(action==='session'){
   if(Object.keys(x).some(k=>k!=='idToken'&&!(review&&k==='reviewSecret')))return answer({error:'bad_request'},400);
   if(typeof x.idToken!=='string'||x.idToken.length<20||x.idToken.length>8192)return answer({error:'auth'},401);
   if(review&&!publicTest&&!await secretEqual(env.REVIEW_ACCESS_SECRET,x.reviewSecret,env.SESSION_SECRET))return answer({error:'review_access'},403);
   const adm=await sendInternal('/internal/session-budget',{method:'POST'});if(!adm.ok)return answer({error:'game_auth_budget'},429,{'Retry-After':'60'});
   a=await lineIdentity(x.idToken,env);if(!a)return answer({error:'auth'},401)
  }else{
   if(Object.keys(x).some(k=>!['secret','grant','transfer'].includes(k))||Object.keys(x).length!==1)return answer({error:'bad_request'},400);
   const role=action==='operator-session'?'host':'monitor',expected=role==='host'?env.HOST_ACCESS_SECRET:env.MONITOR_ACCESS_SECRET;
   if(!env.HOST_ACCESS_SECRET||!env.MONITOR_ACCESS_SECRET||env.HOST_ACCESS_SECRET===env.MONITOR_ACCESS_SECRET||env.HOST_ACCESS_SECRET===env.SESSION_SECRET||env.MONITOR_ACCESS_SECRET===env.SESSION_SECRET)return answer({error:'auth'},401);
   if(x.transfer===true){
    transfer=await check(env.SESSION_SECRET,bearer(r));
    if(!transfer||transfer.role!==role||transfer.stage!==stage||transfer.origin!==op||transfer.game===game)return answer({error:'auth'},401);
   }else if('grant' in x){if(!publicTest||role!=='host'||typeof x.grant!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(x.grant))return answer({error:'auth'},401);const gr=await sendInternal('/internal/consume-host-link',{method:'POST',body:JSON.stringify({grant:x.grant})});if(!gr.ok)return answer({error:'auth'},401)}else if(!await secretEqual(expected,x.secret,env.SESSION_SECRET))return answer({error:'auth'},401);
   a={role,sub:enc(await hmac(env.SESSION_SECRET,'operator:'+role))}
  }
  const previous=await check(env.SESSION_SECRET,bearer(r)||(!isPublic?cookie(r,game):''));const sid=previous?.game===game&&previous?.stage===stage&&previous?.sub===a.sub&&previous?.role===a.role&&previous?.origin===(isPublic?pub:op)?previous.sid:crypto.randomUUID();
  const exp=transfer?transfer.exp:Date.now()+40*60*1000,token=await issue(env.SESSION_SECRET,{...a,game,sid,stage,origin:isPublic?pub:op,exp});
  // Operator cookie is for same-origin authenticated SID renewal only, never API authorization.
  const n='bingo_op_'+game.replaceAll('-','_'),headers=isPublic?{}:{'Set-Cookie':n+'='+token+'; Path=/api/'+game+'/; HttpOnly; SameSite=Strict; Max-Age=2400'+(u.protocol==='https:'?'; Secure':'')};
  return answer({ok:true,role:a.role,token,expiresAt:exp},200,headers)
 }
 if(action==='ws'){
  if(r.method!=='GET'||!origin||r.headers.get('upgrade')?.toLowerCase()!=='websocket'||[...u.searchParams.keys()].some(k=>k!=='last'))return answer({error:'upgrade'},426)
  const proto=(r.headers.get('sec-websocket-protocol')||'').split(',').map(v=>v.trim());
  if(proto.length!==2||proto[0]!==PROTOCOL||!/^tkt-[A-Za-z0-9_-]{43}$/.test(proto[1]))return answer({error:'ticket'},401);
  internal.set('upgrade','websocket');internal.set('sec-websocket-protocol',PROTOCOL);internal.set('x-bingo-ticket',proto[1].slice(4));
  return stub.fetch(new Request(u,{method:'GET',headers:internal}))
 }
 if(!['GET','POST'].includes(r.method))return answer({error:'method'},405);
 const a=await check(env.SESSION_SECRET,bearer(r));if(!a||a.game!==game||a.stage!==stage||a.origin!==(isPublic?pub:op)||isPublic&&a.role!=='player'||isOperator&&a.role==='player')return answer({error:'session'},401)
 if(action==='host-link'&&(!publicTest||a.role!=='host'))return answer({error:'role'},403);
 internal.set('x-bingo-auth',JSON.stringify(a));
 if(action==='open'&&round>1){
  if(a.role!=='host')return answer({error:'role'},403);const prev=day+'-'+(round-1);const ph=new Headers(internal);ph.set('x-bingo-game',prev);
  const pr=await env.GAMES.getByName(stage+':'+prev).fetch(new Request(new URL('/internal/phasecheck',u),{headers:ph}));if(!pr.ok||(await pr.json()).phase!=='ended')return answer({error:'previous_game_not_ended'},409)
 }
 let b;if(r.method==='POST'){try{b=await body(r)}catch{return answer({error:'bad_request'},400)}}
 const resp=await stub.fetch(new Request(u,{method:r.method,headers:internal,...(r.method==='POST'?{body:JSON.stringify(b)}:{})}));
 return cors(resp,origin,pub)
 }catch{return answer({error:'request_failed'},503)}
}};

