'use strict';
const $=id=>document.getElementById(id),notice=s=>$('notice').textContent=s;
const call=async(a,data)=>{const r=await fetch('/api/'+a,{method:data===undefined?'GET':'POST',credentials:'same-origin',...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok){const e=Error(r.status===401?'認証・有効期限を確認してください。':r.status===429?'上限に達しました。':'操作できませんでした。');e.status=r.status;throw e}return r.json()};
const fmt=t=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'medium',timeStyle:'short'}).format(t);
function clearInvite(){$('link').value='';$('invite').hidden=true}
function showAuth(){$('login').hidden=false;$('manage').hidden=true;clearInvite()}
function showManage(){$('login').hidden=true;$('manage').hidden=false}
let busy=false;
async function run(f){if(busy)return;busy=true;notice('');try{await f()}catch(e){notice(e.message);if(e.status===401)showAuth()}finally{busy=false}}
async function load(){let x=await call('device-admin-list');showManage();const list=$('devices');list.replaceChildren();if(!x.devices.length)list.textContent='登録済み端末はありません。';for(const d of x.devices){const row=document.createElement('div');row.className='row';const title=document.createElement('strong');title.textContent=d.label;const dates=document.createElement('p');const active=d.revoked===null&&d.expires>Date.now();dates.textContent=active?'有効期限：'+fmt(d.expires):d.revoked?'失効済み':'期限切れ';dates.className='fine';row.append(title,dates);if(active){const b=document.createElement('button');b.className='danger';b.textContent='この端末を失効';b.onclick=()=>{if(confirm(d.label+' の操作権限を失効しますか？'))run(async()=>{await call('device-admin-revoke',{id:d.id});await load();notice('端末を失効しました。')})};row.append(b)}list.append(row)}}
$('auth').onsubmit=e=>{e.preventDefault();const secret=$('secret').value;$('secret').value='';run(async()=>{await call('device-admin-login',{secret});await load()})};
$('add').onsubmit=e=>{e.preventDefault();run(async()=>{clearInvite();const x=await call('device-admin-invite',{label:$('name').value.trim()});$('name').value='';$('link').value=x.link;$('invite').hidden=false;notice('15分間有効の登録用リンクを発行しました。')})};
$('copy').onclick=()=>run(async()=>{await navigator.clipboard.writeText($('link').value);notice('コピーしました。')});
$('hide').onclick=clearInvite;$('reload').onclick=()=>run(load);$('logout').onclick=()=>run(async()=>{await call('device-admin-logout',{});showAuth();notice('管理を終了しました。')});
load().catch(showAuth);
