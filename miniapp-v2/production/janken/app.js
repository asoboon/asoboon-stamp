import {jstDate,msToMidnight} from './clock.js';
const $=x=>document.querySelector(x),content=$('#content'),tag=$('#tag'),toast=$('#toast');
const lab=location.hostname==='127.0.0.1'||location.hostname==='localhost',host=location.pathname==='/host',wall=location.pathname==='/wall',customer=!host&&!wall;
if(wall)document.body.classList.add('wall');
const API=lab||host||wall?location.origin:'https://asoboon-janken-production.asoboon425.workers.dev';
const HANDS=['rock','scissors','paper'],EM={rock:'✊',scissors:'✌️',paper:'✋'},JN={rock:'グー',scissors:'チョキ',paper:'パー'},PR={win:'勝ち賞',draw:'あいこ賞',loss:'負け賞'},RE={win:'勝ち',draw:'あいこ',loss:'負け'};
let state={phase:'waiting',id:0,seq:0,revealed:[],entries:0},picks=[],selectedHand=null,token='',socket=null,timer=null,retry=0,busy=false,synced=false,selectIdx=0,lastId=0,localAuth=sessionStorage.getItem('janken-lab-id')||null,filter='',lastError='';
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const phase={waiting:'開催準備中',open:'参加受付中',locked:'じゃんけん発表待ち',rescue:'チャンス受付中',ended:'大会終了'};const STAGES=['最初のじゃんけん','ダブルチャンス','ラストチャンス'];
function error(e){lastError=e?.message||String(e);toast.textContent=lastError}
async function http(a,data,method='POST'){const h={};if(method==='POST')h['Content-Type']='application/json';if(token)h.Authorization='Bearer '+token;const r=await fetch(API+'/api/'+a,{method,headers:h,...(method==='POST'?{body:JSON.stringify(data||{})}:{}),signal:AbortSignal.timeout(8000)});if(!r.ok){if(r.status===401)token='';throw Error(({401:'認証が必要です',409:'開催状況が変わりました。再確認してください',429:'通信上限です。会場のスタッフに確認してください',503:'現在は開催準備中です'})[r.status]||'通信エラー '+r.status)}return r.json()}
let restoreAttempt=false;function accept(s){if(s.day===state.day&&s.seq<state.seq)return;const changed=lastId!==s.id;if(changed){lastId=s.id;picks=[];selectIdx=0;filter=''}if(changed||state.revealed.length!==s.revealed.length)selectedHand=null;state=s;synced=true;retry=0;paint();if(customer&&!token&&!restoreAttempt){restoreAttempt=true;let q;try{q=JSON.parse(sessionStorage.getItem('janken-pending')||'null')}catch{}if(q&&q.id===state.id&&q.day===state.day&&state.phase==='open'){selectedHand=q.hand||null;paint()}else if(localStorage.getItem('janken-entered')===state.day)restore(false)}}
function stop(){clearTimeout(timer);timer=null;if(socket){let w=socket;socket=null;w.close()}synced=false}
function reconnect(){if(timer||document.hidden||retry>=4)return;timer=setTimeout(()=>{timer=null;connect()},Math.min(60000,2000*2**retry++)+Math.random()*1500)}
async function connect(){if(document.hidden||socket)return;try{let ps=['janken-v1'];if(token)ps.push('tkt-'+(await http('ticket',{})).ticket);const w=new WebSocket(API.replace(/^http/,'ws')+'/api/ws',ps);socket=w;w.onmessage=e=>{if(w!==socket)return;try{const m=JSON.parse(e.data);if(m.type==='state')accept(m.state)}catch{}};w.onclose=()=>{if(w===socket){socket=null;synced=false;paint();reconnect()}};w.onerror=()=>{if(w===socket){synced=false;paint()}}}catch(e){error(e);retry>=4||reconnect()}}
async function refresh(){if(busy)return;try{if(token)accept(await http('snapshot',null,'GET'));else accept(await http('status',null,'GET'));if(!token&&host)paint()}catch(e){error(e)}}
let liffLoader=null;async function loadLiff(){if(window.liff)return;if(!liffLoader)liffLoader=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://static.line-scdn.net/liff/edge/2/sdk.js';s.onload=resolve;s.onerror=()=>reject(Error('LINE認証の読み込みに失敗'));document.head.append(s)});await liffLoader}
async function session(allowLogin=true){if(token)return true;if(lab){const t=localAuth||(localAuth=crypto.randomUUID());sessionStorage.setItem('janken-lab-id',t);token=(await http('session',{testId:t,role:'player'})).token;return true}
 await loadLiff();if(!window.liff)throw Error('LINEから開いてください');await liff.init({liffId:'2009884613-ELc6kolf'});if(!liff.isLoggedIn()){if(allowLogin)liff.login({redirectUri:location.href});return false}const idToken=liff.getIDToken();if(!idToken)throw Error('LINE認証を確認してください');token=(await http('session',{idToken,role:'player'})).token;return true}
function handButtons(){return '<div class="hands">'+HANDS.map(h=>'<button data-hand="'+h+'" class="'+((customer?selectedHand===h:picks[0]===h)?'chosen':'')+'" '+(busy?'disabled':'')+'>'+EM[h]+'<span>'+JN[h]+'</span></button>').join('')+'</div>'}
function slots(vals,editable=false){return '<div class="rounds">'+[0,1,2].map(i=>'<div class="slot '+(editable&&i===selectIdx?'current':'')+'" '+(editable?'data-slot="'+i+'"':'')+'><small>'+['最初の手','ダブル用','ラスト用'][i]+'</small><strong>'+(EM[vals[i]]||'？')+'</strong><small>'+(JN[vals[i]]||'えらぶ')+'</small></div>').join('')+'</div>'}
function currentChoice(){return handButtons()+(selectedHand?'<p class="notice">えらんだ手：'+EM[selectedHand]+' '+JN[selectedHand]+'</p>':'<p class="subtle">手をひとつえらんでね。</p>')}
function playerHistory(p){return (p.results||[]).map((r,i)=>'<div class="row entry"><b>'+STAGES[i]+'</b><span>'+EM[p.picks[i]]+' 対 '+EM[state.revealed[i]]+'　'+RE[r]+'</span></div>').join('')}
function latestResult(p){
 const i=(p.results||[]).length-1;if(i<0)return '';
 const r=p.results[i],label=RE[r];if(!label)return '';
 const own=p.picks[i],other=state.revealed[i],resultStage=state.format==='single'?'じゃんけん':STAGES[i];
 return '<section class="outcome outcome-'+r+'" aria-label="'+resultStage+'の結果"><p class="outcome-stage">'+resultStage+'の結果</p><div class="outcome-title">'+label+'！</div><div class="versus"><div><span>'+EM[own]+'</span><small>あなた</small></div><b>vs</b><div><span>'+EM[other]+'</span><small>スタッフ</small></div></div>'+(p.prize?'<div class="outcome-award">'+(p.prize==='win'?'🏆 ':'')+PR[p.prize]+' 獲得！</div>':'')+'</section>'
}
function prize(p){return p&&p.prize?'<div class="panel '+(p.prize==='win'?'win':'')+'"><p class="result">'+(p.prize==='win'?'🏆 ':p.prize==='draw'?'🤝 ':'🎁 ')+PR[p.prize]+'！</p><p>第'+p.game+'大会　'+(p.claimed?'交換済み':'スタッフに見せてね')+'</p><div class="code">'+esc(p.code)+'</div><p>'+ (p.claimed?'ありがとう！':'景品の交換は1回だけ')+'</p></div>':''}
function paint(){
 tag.textContent=(state.phase==='rescue'?STAGES[state.revealed.length]+'受付中':(phase[state.phase]||'開催準備中'))+(state.id?' • 第'+state.id+'大会':'')+(synced?'':' • 通信確認中');
 if(!lastError)toast.textContent='';
 if(host){if(!token){content.innerHTML='<div class="panel"><h2>スタッフ専用</h2><p>スタッフ専用リンクから開いてください。</p><button class="quiet" id="login">接続を再確認</button></div>';$('#login').onclick=()=>staffLogin('');return}
 let html='<div class="panel"><div class="row"><h2>開催管理</h2><b>参加 '+state.entries+'人</b></div>';
 if((state.phase==='waiting'||state.phase==='ended')&&state.id<(state.maxGames||3)){html+='<p>スタッフの手をひとつ選んでください。受付開始後は変更できません。</p>'+handButtons()+'<button class="primary" id="open" '+(picks.filter(Boolean).length===1&&synced&&!busy?'':'disabled')+'>受付開始</button>'}
 else if(state.phase==='open')html+='<p>お客様の参加を受付中。参加者の手は見えません。</p><button class="primary" id="lock" '+(synced&&!busy?'':'disabled')+'>受付締切・ゲーム開始</button>';
 else if(state.phase==='locked'||state.phase==='rescue'){const stage=state.revealed.length;html+='<h3>'+(state.format==='single'?'結果発表':STAGES[stage])+'</h3><p>登録済みの手を発表します。</p>'+(state.format==='single'?'':slots(state.revealed))+(state.phase==='rescue'?'<p><b>チャンス対象 '+(state.eligible||0)+'人 ／ 手を選択済み '+(state.selected||0)+'人</b></p><p class="subtle">未選択のまま発表すると、その人は前回の結果の賞になります。</p>':'')+'<button class="primary" id="reveal" '+(synced&&!busy?'':'disabled')+'>じゃんけんぽん！</button>'}
 else html+='<h3>本日の開催枠終了</h3>';
 html+='</div><div class="panel"><h2>景品交換</h2><div class="row">'+Object.keys(PR).map(k=>'<b>'+PR[k]+' '+(state.counts?.[k]||0)+'</b>').join('')+'</div><label>引換番号で検索</label><input id="filter" value="'+esc(filter)+'" placeholder="お客様画面の番号"><div id="prizes"></div></div><div class="panel"><a href="/wall" target="_blank" rel="noopener">会場モニターを開く ↗</a></div>';content.innerHTML=html;
 for(let a of ['open','lock','reveal'])if($('#'+a))$('#'+a).onclick=()=>command(a,a==='open'?{hand:picks[0]}:a==='reveal'?{stage:state.revealed.length}:{});
 $('#filter').oninput=e=>{filter=e.target.value;renderClaims()};renderClaims();
 }else if(wall){content.innerHTML='<div class="panel"><div class="big">'+(EM[state.revealed.at(-1)]||'✊✌️✋')+'</div><div class="result">'+(state.revealed.length?(state.format==='single'?'スタッフの手':STAGES[state.revealed.length-1])+'　'+JN[state.revealed.at(-1)]:phase[state.phase])+'</div><p class="big" style="font-size:32px">'+state.entries+'人参加</p>'+(state.format==='single'?'':slots(state.revealed))+'</div>';return}
 else{const p=state.player;let html='';
 if(p){
  const stage=state.revealed.length,eligible=state.format!=='single'&&state.mode==='sequential'&&state.phase==='rescue'&&!p.prize;
  html+=latestResult(p);
  if(!p.prize||p.results.length>1)html+='<div class="panel"><h2>'+(p.prize?'結果発表！':eligible?STAGES[stage]:'エントリー完了！')+'</h2>'+(p.results.length>1?'<details class="result-history"><summary>これまでの結果</summary>'+playerHistory(p)+'</details>':'');
  if(!p.prize){
   if(eligible&&p.picks.length===stage){const prev=p.results.at(-1);html+='<p class="notice">'+(prev==='draw'?'もう1回あいこで勝ち賞！':prev==='loss'&&p.results.length===2&&p.results[0]==='loss'?'もう1回負けたら勝ち賞！':'まだ勝ち賞のチャンス！')+'</p>'+currentChoice()+'<button class="primary" id="pick" '+(selectedHand&&synced&&!busy?'':'disabled')+'>この手で決定</button>'}
   else{html+='<div class="big">'+(EM[p.picks.at(-1)]||'？')+'</div><p class="notice">手を決めたよ！スタッフの発表を待とう。</p>'}
  }
  if(!p.prize||p.results.length>1)html+='</div>';html+=prize(p)
 }else if(state.phase==='open'&&state.mode==='sequential'){html+='<div class="panel"><h2>じゃんけんの手をえらぼう！</h2>'+currentChoice()+'<button class="primary" id="enter" '+(selectedHand&&synced&&!busy?'':'disabled')+'>この手で参加する</button><p class="subtle">'+(state.format==='single'?'1回勝負！勝ち・あいこ・負けで景品が決まるよ。':'勝ったら勝ち賞！あいこ・負けでもダブルチャンスがあるよ。')+'</p></div>'}
 else if(state.phase==='open'&&state.mode==='legacy'){html+='<div class="panel"><h2>受付中</h2><p>前の方式の大会です。スタッフへお声がけください。</p></div>'}
 else html+='<div class="panel"><h2>'+phase[state.phase]+'</h2><p>'+ (state.phase==='locked'||state.phase==='rescue'?'参加受付は終了しました。次の大会をお待ちください。':'受付が始まると、この画面から参加できます。')+'</p></div>';
 if(!token)html+='<div class=panel><button class=quiet id=restore>参加履歴・景品を確認する</button></div>';const history=(state.history||[]).filter(x=>x.game!==p?.game);html+=history.map(prize).join('');content.innerHTML=html;
 if($('#enter'))$('#enter').onclick=enter;if($('#pick'))$('#pick').onclick=pick;if($('#restore'))$('#restore').onclick=()=>restore(true);
 }
 content.querySelectorAll('[data-slot]').forEach(b=>b.onclick=()=>{selectIdx=Number(b.dataset.slot);paint()});content.querySelectorAll('[data-hand]').forEach(b=>b.onclick=()=>{if(customer)selectedHand=b.dataset.hand;else{picks=[b.dataset.hand];selectIdx=0}paint()});
}
function renderClaims(){const e=$('#prizes');if(!e)return;e.replaceChildren();for(const p of (state.prizes||[]).filter(p=>!filter||p.code.includes(filter)).slice(0,filter?50:200)){const row=document.createElement('div');row.className='row entry';const v=document.createElement('b');v.textContent='第'+p.game+' '+p.code+' '+PR[p.prize];const b=document.createElement('button');b.textContent=p.claimed?'交換済み':'交換完了';b.disabled=!!p.claimed||busy||!synced;b.onclick=()=>{if(confirm(PR[p.prize]+'の景品を交換済みにしますか？'))command('claim',{code:p.code})};row.append(v,b);e.append(row)}}
async function command(a,data){if(busy||!synced)return;if(a==='open'&&!confirm('この手を確定して受付を開始しますか？'))return;if(a==='lock'&&!confirm('参加受付を締め切りますか？'))return;if(a==='reveal'&&state.phase==='rescue'&&state.selected<state.eligible&&!confirm('まだ '+(state.eligible-state.selected)+'人が手を選んでいません。発表すると、その人は前回の結果の賞で確定します。発表しますか？'))return;busy=true;paint();try{accept(await http(a,{...data,seq:state.seq,commandId:crypto.randomUUID()}));lastError='';toast.textContent=''}catch(e){error(e)}finally{busy=false;paint()}}
async function restore(allowLogin=false){if(busy)return;busy=true;try{if(!await session(allowLogin))return;accept(await http('snapshot',null,'GET'));stop();await connect()}catch(e){error(e)}finally{busy=false;paint()}}
async function enter(){if(busy||!synced)return;busy=true;const selected=selectedHand;paint();try{sessionStorage.setItem('janken-pending',JSON.stringify({id:state.id,day:state.day,hand:selected}));if(!await session())return;accept(await http('enter',{game:state.id,hand:selected}));sessionStorage.removeItem('janken-pending');localStorage.setItem('janken-entered',state.day||'1');stop();await connect();lastError='';toast.textContent=''}catch(e){error(e)}finally{busy=false;paint()}}
async function pick(){if(busy||!synced||!selectedHand||!token)return;busy=true;const hand=selectedHand,stage=state.revealed.length;paint();try{accept(await http('pick',{game:state.id,stage,hand}));lastError='';toast.textContent=''}catch(e){error(e)}finally{busy=false;paint()}}
$('#sync').onclick=async()=>{lastError='';retry=0;stop();await refresh();connect()};
let midnightTimer=null;function scheduleRollover(){clearTimeout(midnightTimer);midnightTimer=setTimeout(()=>{rollover();scheduleRollover()},msToMidnight()+100)}
function rollover(){if(state.day===jstDate())return;stop();token='';state={day:jstDate(),phase:'waiting',id:0,seq:0,revealed:[],entries:0};lastId=0;picks=[];selectedHand=null;selectIdx=0;restoreAttempt=false;retry=0;lastError='';paint();if(!document.hidden){if(host)staffLogin('');else connect()}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else{if(state.day&&state.day!==jstDate())rollover();else{retry=0;connect()}scheduleRollover()}});
scheduleRollover();
async function staffLogin(grant){try{const a=await http('session',{role:'host',...(grant?{grant}:{})});token=a.token;lastError='';toast.textContent='';stop();await connect()}catch(e){if(grant)error(e);else{lastError='';paint();connect()}}}
paint();if(host){const g=new URLSearchParams(location.hash.slice(1)).get('staff');if(g)history.replaceState(null,'',location.pathname+location.search);staffLogin(g||'')}else connect();
