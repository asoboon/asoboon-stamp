/* ASOBooN LINE MINI App v2 / same-app reception flow */
(()=>{'use strict';
const E=window.ASOBOON_V2_ENV||{};
const R=window.ASOBOON_V2_RULES||{};
const D=window.ASOBOON_V2_BUSINESS_DAY||{};
const STORAGE_NS=String(E.storageNamespace||E.environment||'develop').replace(/[^a-z0-9_-]/gi,'_');
const CACHE_KEY=`asoboon_v2_current_reservation_${STORAGE_NS}_v1`;
const CALL_KEY=`asoboon_v2_callstatus_${STORAGE_NS}_v1`;
const PENDING_KEY=`asoboon_v2_pending_reception_${STORAGE_NS}_v1`;
const POST_TIMEOUT_MS=45000;
const GET_TIMEOUT_MS=5000;
const POLL_DEADLINE_MS=60000;
const SUBMIT_WATCHDOG_MS=120000;
const PENDING_TTL_MS=24*60*60*1000;
// Shared with HOME. Do not reuse its long-lived cached numbers for booking.
const CROWD_CACHE_KEY='asoboon_v2_crowd_snapshot_production_v1';
const CROWD_FRESH_MS=90000; // same verified freshness window as the public HOME board
const CROWD_MANUAL_COOLDOWN_MS=20000;
// Exact AirWAIT LINE/onsite pool names; WEB IDs MUST NOT be substituted.
const LINE_REMAINING_NAMES=Object.freeze({
  '平日':Object.freeze({'0023':'すぐ入場受付【平日】','0025':'14時から【平日】'}),
  '平日特定日':Object.freeze({'0035':'10時15分から【平日特定日】','0037':'13時45分から【平日特定日】'}),
  '土日祝日':Object.freeze({'0029':'10時25分頃入場【土休日特定日】','0031':'12時50分頃入場【土休日特定日】','0033':'15時15分頃入場時間【土休日特定日】'})
});
let LINE_OPEN_TIMER=0;
let PROCESSING_TIMER=0,PROCESSING_STARTED_AT=0,PROCESSING_STAGE='';
let remainingDetails=null,remainingCheckedAt=0,remainingLoading=false,remainingLastAttempt=0,remainingCooldownTimer=0;
const LINE_STORE_ONLY=E.lineStoreOnly===true||E.environment==='develop';
const DEVELOP_TEST_ONLY=E.environment==='develop'&&new URLSearchParams(location.search).get('dev')==='0042'&&Boolean(E.developTestWaitType?.waitTypeId);
const S={
  mode:'web',day:null,waitTypes:null,slots:[],slot:null,
  adult:1,child:0,infant:0,agree:false,location:null,
  health:null,canCreate:false,busy:false,locked:false,recovering:false,generation:0,submitSeq:0,profilePermission:'checking',profilePrompting:false,profileAutoPrompted:false,profileHelp:''
};
let CTX=null;
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const total=()=>S.adult+S.child+S.infant;
const kids=()=>S.child+S.infant;
const price=()=>typeof R.priceFor==='function'?R.priceFor(S):S.adult*600+S.child*900+(S.infant>0?900:0);
const maxTotal=()=>Number(R.limits?.maxTotalPeople||10);
const kidsPerAdult=()=>Number(R.limits?.childrenPerAdult||3);
const validPeople=()=>S.adult>=1&&S.child>=0&&S.infant>=0&&total()<=maxTotal()&&kids()<=S.adult*kidsPerAdult();
const fmtYen=n=>Number(n||0).toLocaleString('ja-JP')+'円';
const fmtDate=v=>{const m=String(v||'').match(/^\d{4}-(\d{2})-(\d{2})$/);return m?`${+m[1]}月${+m[2]}日`:String(v||'')};
function clockMinutes(v){const m=String(v||'').match(/^(\d{1,2}):(\d{2})$/);return m?Number(m[1])*60+Number(m[2]):NaN}
function lineOpenClock(){return String(R.lineReceptionOpen||R.onsiteOpen||'09:30')}
function lineOpenDisplay(){const m=lineOpenClock().match(/^(\d{1,2}):(\d{2})$/);return m?`${Number(m[1])}:${m[2]}`:lineOpenClock()}
function lineOpenMinutes(){const n=clockMinutes(lineOpenClock());return Number.isFinite(n)?n:570}
function lineReceptionBeforeOpen(){const n=jstClock();return n.hour*60+n.minute<lineOpenMinutes()}
function lineReceptionClosedText(){return lineReceptionBeforeOpen()?`LINE当日受付は${lineOpenDisplay()}からです。開始後、LINE受付枠をLINEから取得できます。`:'本日のLINE当日受付は終了しました。次の営業日の受付開始時刻をご確認ください。'}
function jstClock(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return{hour:Number(p.hour),minute:Number(p.minute),second:Number(p.second)}}
function lineReceptionOpenNow(){
 const n=jstClock(),minutes=n.hour*60+n.minute;
 if(minutes<lineOpenMinutes())return false;
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 const calendarDate=parts.year+'-'+parts.month+'-'+parts.day;
 // At 19:00 the operational day becomes tomorrow; never offer tomorrow's tickets tonight.
 if((S.day?.operationalDate&&String(S.day.operationalDate)!==calendarDate)||
    (typeof D.operationalDate==='function'&&D.operationalDate()!==calendarDate))return false;
 const closing=clockMinutes(String(S.day?.closingTime||'18:00'));
 return !Number.isFinite(closing)||minutes<closing;
}
function scheduleLineOpen(){clearTimeout(LINE_OPEN_TIMER);if(lineReceptionOpenNow())return;const n=jstClock(),now=n.hour*60+n.minute;let delta=lineOpenMinutes()-now;if(delta<=0)delta+=24*60;const seconds=Math.max(1,delta*60-n.second);LINE_OPEN_TIMER=setTimeout(()=>{LINE_OPEN_TIMER=0;if(String(new URLSearchParams(location.search).get('view')||'home')==='reception')void boot()},Math.min(seconds*1000+150,6*60*60*1000))}
function friendlyError(value){const code=String(value||'');if(code==='3537'||code==='AIRWAIT_CREATE_ERROR_RC_3537')return '予約上限数を超えています。';const map={
  LINE_PROFILE_INVALID:'LINEの本人情報を確認できませんでした。ミニアプリを完全に閉じ、公式LINEのメニューから開き直してください。受付番号が表示されていなければ、受付は完了していません。',
  LINE_PROFILE_REAUTHORIZE:'LINEプロフィールの利用許可を確認できません。ミニアプリを完全に閉じ、公式LINEから開き直し、許可画面が出たら同意してください。',
  LINE_PROFILE_SCOPE_REQUIRED:'LINEプロフィールの利用許可が必要です。ミニアプリを公式LINEから開き直し、許可画面が出たら同意してください。',
  LINE_PROFILE_TEMPORARILY_UNAVAILABLE:'LINEの本人確認サービスが一時的に混雑しています。時間をおいてミニアプリを開き直してください。',
  LINE_PROFILE_FAILED:'LINEプロフィールを確認できません。ミニアプリを完全に閉じ、公式LINEから開き直してください。',
  LINE_TOKEN_VERIFY_FAILED:'LINEログイン情報の有効期限を確認できません。公式LINEから開き直してください。',
  LINE_TOKEN_EXPIRED:'LINEログインの有効期限が切れています。ミニアプリを完全に閉じて開き直してください。',
  LINE_ACCESS_TOKEN_INVALID:'LINEログイン情報を確認できません。ミニアプリを完全に閉じ、公式LINEから開き直してください。',
  LINE_PROFILE_TIMEOUT:'LINEの本人確認に時間がかかっています。時間をおいてもう一度お試しください。',
  LINE_CHANNEL_MISMATCH:'LINE連携設定を確認できません。受付スタッフへお声がけください。',
  PRIOR_RECEPTION_STATUS_UNVERIFIED:'前の受付が終了したか確認できません。新しい番号は発行していません。少し時間をおいて再確認してください。',
  PRIOR_RECEPTION_RECHECK_CONFLICT:'受付状況が変更されました。新しい受付は送っていません。呼出画面で最新の番号をご確認ください。',
  LIFF_NOTIFICATION_TOKEN_ALREADY_CLAIMED_REOPEN_MINIAPP:'LINE通知の準備を新しくするため、一度このミニアプリを閉じ、LINEから開き直して受付してください。前の受付を勝手に消すことはありません。',
  WAIT_TYPE_NOT_AVAILABLE:'選択した受付枠は現在利用できません。最新の受付状況を確認してください。',
  WAIT_TYPE_NOT_ALLOWED_FOR_DAY:'本日の受付枠ではありません。画面を開き直して最新情報をご確認ください。',
  WAIT_TYPE_MODE_MISMATCH:'受付方法と受付枠が一致していません。画面を開き直してください。',
  WEB_NOT_OPEN_YET:'LINE当日受付は9:30からです。受付開始までお待ちください。',
  ONSITE_NOT_OPEN_YET:'LINE受付は9:30からです。受付開始までお待ちください。',
  RECEPTION_CLOSED_FOR_DAY:'本日の受付は終了しています。',
  CLOSED_DAY:'本日は休館日です。',

  AIRWAIT_NO_TICKETS_TODAY:'本日の受付は現在利用できません。',
  AIRWAIT_RECEPTION_UNAVAILABLE:'本日の受付は現在利用できません。',
  AIRWAIT_PEOPLE_OVER_LIMIT:'この人数では受付できません。人数をご確認ください。',
  AIRWAIT_RECEPTION_ENDED:'予約上限数を超えています。',
  AIRWAIT_UNAUTHORIZED_OPERATION:'受付システムに接続できません。時間をおいてもう一度お試しください。',
  AIRWAIT_UNREGISTERED_DATA:'選択した受付枠を受付システムへ登録できませんでした。最新の受付状況を確認して、もう一度お試しください。',
  AIRWAIT_WAIT_TYPE_UNUSED:'選択した受付枠は現在利用できません。画面を開き直して最新の受付状況をご確認ください。',
  AIRWAIT_OUTSIDE_RECEPTION_TIME:'現在は受付時間外です。',
  AIRWAIT_WAIT_TYPE_OUTSIDE_TIME:'選択した回は現在受付時間外です。',
  AIRWAIT_BELOW_MIN_PEOPLE:'選択した回の受付可能人数に達していません。',
  AIRWAIT_INPUT_ERROR:'受付内容を確認できません。画面を開き直してもう一度お試しください。',
  AIRWAIT_SYSTEM_ERROR:'受付システム側で一時的なエラーが発生しました。受付は成立していません。時間をおいてもう一度お試しください。',
};if(/^AIRWAIT_CREATE_ERROR_RC_/.test(code))return '受付システムから確認できないエラーが返されました。受付は成立していません。画面を開き直してもう一度お試しください。';return map[code]||code||'受付を確定できませんでした。'};

function render(){const methodBlock=LINE_STORE_ONLY?'':`<div class="rec-methods"><button id="recWeb" class="rec-method active" type="button"><span>🌐</span><strong>LINE受付</strong><small>来場前にLINEミニアプリの中で受付します。</small></button><button id="recOnsite" class="rec-method onsite" type="button"><span>📍</span><strong>LINE受付</strong><small>ASOBooN付近で現在地を確認して受付します。</small></button></div>`;const locationBlock=LINE_STORE_ONLY?'':`<div id="recLocation" class="rec-location" hidden><p id="recLocationText">LINE受付は、施設から500m以内・位置情報の精度200m以内を確認します。</p><button id="recLocationBtn" type="button">現在地を確認する</button></div>`;return `<section class="page-card"><div class="page-head orange"><small>LINE 当日受付 / LINE受付枠</small><h2>当日受付</h2></div><div class="page-body"><div class="rec-wrap">
<div id="recStatus" class="rec-status">LINE接続と受付環境を確認しています…</div>
<div id="recWebFallback" class="rec-web-fallback" hidden>
<strong>LINE受付が進まないとき</strong>
<p>従来のWEB受付から取得できる枠もあります。受付可能な回と残数は移動先でご確認ください。</p>
<a href="https://airwait.jp/WCSP/storeDetail?storeNo=AKR2298124918" target="_blank" rel="noopener noreferrer" data-external="1">AirWAITのWEB受付を開く ↗</a>
</div>
 <div id="recProfileConsent" class="rec-status warn" hidden>
 <strong id="recProfileConsentTitle">LINEの利用許可が必要です</strong>
 <p id="recProfileConsentText">受付するにはプロフィールの利用許可が必要です。</p>
 <button id="recProfileConsentButton" type="button">LINEの承認画面を開く</button>
 </div>
${methodBlock}
<div id="recDay" class="rec-day"><span><small>営業区分</small><strong>確認中</strong></span><b>—</b></div>
<h3 class="rec-title">① ご利用の回</h3><div id="recSlots" class="rec-slots"><div class="rec-status">受付枠を確認しています…</div></div>
${E.environment==='production'?`<div id="recRemainingInfo" class="rec-remaining-info" hidden><span id="recRemainingNote">LINE受付の残り人数を確認しています…</span><button id="recRemainingRefresh" class="rec-remaining-refresh" type="button">人数を更新 <span aria-hidden="true">↻</span></button></div>
<p class="rec-remaining-caution">残人数は目安です。受付前に変わることがあります。</p>`:''}
${locationBlock}
<h3 class="rec-title">② ご利用人数</h3><div class="rec-people">
<div class="rec-person"><span><strong>おとな</strong><small>600円</small></span><div class="rec-stepper"><button type="button" data-rec-k="adult" data-rec-d="-1">−</button><output id="recAdult">1</output><button type="button" data-rec-k="adult" data-rec-d="1">＋</button></div></div>
<div class="rec-person"><span><strong>こども</strong><small>6か月〜小6 / 900円</small></span><div class="rec-stepper"><button type="button" data-rec-k="child" data-rec-d="-1">−</button><output id="recChild">0</output><button type="button" data-rec-k="child" data-rec-d="1">＋</button></div></div>
<div class="rec-person"><span><strong>0〜5か月</strong><small>1人目900円 / 2人目以降無料</small></span><div class="rec-stepper"><button type="button" data-rec-k="infant" data-rec-d="-1">−</button><output id="recInfant">0</output><button type="button" data-rec-k="infant" data-rec-d="1">＋</button></div></div>
</div>
<div class="rec-summary"><div class="rec-line"><span>受付方法</span><strong id="recModeLabel">${DEVELOP_TEST_ONLY?'Developingテスト':'LINE受付'}</strong></div><div class="rec-line"><span>回</span><strong id="recSlotLabel">未選択</strong></div><div class="rec-line"><span>合計人数</span><strong id="recPeopleTotal">1名</strong></div><div class="rec-line total"><span>料金目安</span><strong id="recPrice">600円</strong></div></div>
<div id="recPeopleMsg" class="rec-status ok">この人数で受付できます。</div>
<section class="rec-disclaimer" aria-labelledby="recDisclaimerTitle"><h3 id="recDisclaimerTitle">ご利用にあたって</h3><p>ご利用にあたりお客様ご自身に関する以下の項目について施設では責任を負いかねますので、あらかじめお知らせいたします。</p><ul><li>施設内での怪我、事故</li><li>お荷物の紛失、盗難</li><li>お客様同士のトラブル</li><li>施設内での衣服の汚れ</li><li>施設ご利用後の感染症罹患</li></ul></section>
<label class="rec-agree"><input id="recAgree" type="checkbox"><span>受付内容とご利用にあたっての案内を確認しました。</span></label>
<button id="recSubmit" class="rec-submit" type="button" disabled>受付確定（確認待ち）</button>
<div id="recProcessing" class="rec-processing" role="status" aria-label="受付手続きの状況" hidden>
  <div class="rec-processing-head"><span class="rec-processing-spinner" aria-hidden="true"></span><div class="rec-processing-heading">
    <strong id="recProcessingTitle" aria-live="polite">受付内容を確認しています</strong>
    <small id="recProcessingDetail" aria-live="polite">営業日と受付内容を照合しています。</small>
  </div></div>
  <div class="rec-processing-steps" aria-label="受付までの流れ">
    <span id="recProcessingStep1" class="rec-processing-step">① 内容確認</span>
    <span id="recProcessingStep2" class="rec-processing-step">② 受付送信</span>
    <span id="recProcessingStep3" class="rec-processing-step">③ 結果確認</span>
  </div>
  <p id="recProcessingWhy" class="rec-processing-why">二重受付や番号の取り違えを防ぐため、確認しています。</p>
  <div class="rec-processing-footer"><span>番号が表示されるまで、再度押さずにお待ちください。</span><small id="recProcessingElapsed" aria-hidden="true">0秒</small></div>
</div>
<div id="recResult" hidden></div>
</div></div></section>`}

function status(text,kind=''){
 const el=$('recStatus');if(!el)return;
 el.className='rec-status'+(kind?' '+kind:'');el.textContent=text;
 const fallback=$('recWebFallback');
 if(fallback)fallback.hidden=!(kind==='bad'||kind==='warn'&&/プロフィール|接続|取得できません|確認できません|タイムアウト|受付枠を取得/.test(String(text))||['prompt','unavailable','failed'].includes(S.profilePermission));
}
// LINE-native consent screen, never an app-made fake dialog.
function showProfileConsent(){
  const panel=$('recProfileConsent'),title=$('recProfileConsentTitle'),message=$('recProfileConsentText'),button=$('recProfileConsentButton');
  if(!panel)return;
  const blocked=['prompt','requesting','unavailable','failed'].includes(S.profilePermission);
  panel.hidden=!blocked;
  if(!blocked)return;
  const scopeUnavailable=S.profilePermission==='unavailable';
  const requesting=S.profilePermission==='requesting';
  const sdkUnsupported=typeof window.liff?.permission?.requestAll!=='function'&&typeof window.liff?.getProfile!=='function';
  if(title)title.textContent=scopeUnavailable?'LINE連携の設定を確認してください':requesting?'LINEの許可を確認しています':'LINEプロフィールの利用許可が必要です';
  if(message)message.textContent=scopeUnavailable?'このミニアプリのLINE設定でプロフィール権限を利用できません。スタッフへお声がけください。':requesting?'LINEの画面で内容を確認し、許可してください。':S.profileHelp||'LINEの承認画面で許可すると、この受付画面で続けられます。';
  if(button){
    button.hidden=requesting||scopeUnavailable||sdkUnsupported;
    button.disabled=requesting||S.busy||S.locked;
    button.textContent='LINEの承認画面を開く';
  }
}
async function queryProfilePermission(generation){
  if(typeof window.liff?.permission?.query!=='function'){
    // Older LIFF SDKs can still open LINE's native consent via getProfile().
    // Never send the returned client profile to our server.
    S.profilePermission=typeof window.liff?.getProfile==='function'?'prompt':'unsupported';
    S.profileHelp='';showProfileConsent();renderForm();return S.profilePermission;
  }
  try{
    const result=await liff.permission.query('profile');
    if(generation!==S.generation)return 'stale';
    const permission=String(result?.state||'');
    S.profilePermission=['granted','prompt','unavailable'].includes(permission)?permission:'failed';
    if(S.profilePermission==='granted')S.profileHelp='';
  }catch{
    if(generation!==S.generation)return 'stale';
    S.profilePermission='failed';
    S.profileHelp='LINEの許可状態を確認できません。通信を確認してから、もう一度お試しください。';
  }
  showProfileConsent();renderForm();return S.profilePermission;
}
async function promptProfilePermission({automatic=false}={}){
  if(S.profilePermission!=='prompt'&&S.profilePermission!=='failed')return false;
  if(S.profilePrompting||S.busy||S.locked||
    (typeof liff?.permission?.requestAll!=='function'&&typeof liff?.getProfile!=='function'))return false;
  // Only trigger automatic consent once when entering this reception view.
  if(automatic){if(S.profileAutoPrompted)return false;S.profileAutoPrompted=true}
  const generation=S.generation;
  S.profilePrompting=true;S.profilePermission='requesting';S.profileHelp='';
  showProfileConsent();renderForm();
  const nativeRequest=typeof liff.permission?.requestAll==='function';
  try{
    // LINE Mini App native permission screen; older SDKs may launch it
    // through getProfile(). Returned profile data is deliberately ignored.
    if(nativeRequest)await liff.permission.requestAll();
    else await liff.getProfile();
  }catch(e){
    if(generation===S.generation){
      const msg=String(e?.message||e||'');
      S.profileHelp=/SkipChannelVerificationScreen|unavailable|not supported/i.test(msg)
        ?'LINEの追加承認画面を開けません。LINEミニアプリの連携設定をご確認ください。'
        :'許可が完了しませんでした。下のボタンからLINEの承認画面を開いてください。';
    }
  }finally{
    S.profilePrompting=false;
    if(generation===S.generation){
      // requestAll() refreshes the LIFF access token. Submit reads a NEW token.
      S.profilePermission='checking';
      const after=(!nativeRequest&&typeof liff.permission?.query!=='function'&&!S.profileHelp)
        ?(S.profilePermission='granted',showProfileConsent(),renderForm(),'granted')
        :await queryProfilePermission(generation);
      if(after==='granted'){
        status('LINEの利用許可を確認しました。受付を続けられます。','ok');
      }else if(after==='prompt'||after==='failed'){
        showProfileConsent();
        status('LINEのプロフィール利用許可を確認できません。承認画面から許可してください。','warn');
      }
    }
  }
  return S.profilePermission==='granted';
}
async function beginProfileConsent(generation){
  try{await waitForLine()}catch{return}
  if(generation!==S.generation)return;
  const permission=await queryProfilePermission(generation);
  if(permission==='prompt'&&window.liff?.isInClient?.()&&
    (typeof liff.permission?.requestAll==='function'||typeof liff.getProfile==='function')){
    // Official LINE MINI App docs allow requesting consent after permission.query.
    // If native presentation is unavailable, the explicit button remains.
    void promptProfilePermission({automatic:true});
  }
}

// These are UI phases, not server-side progress percentages. Never imply a
// number has been issued until the authenticated response confirms it.
function renderProcessing(){
 const panel=$('recProcessing');if(!panel||panel.hidden)return;
 const age=Math.max(0,Math.floor((Date.now()-PROCESSING_STARTED_AT)/1000));
 const stages=['check','send','verify'],at=Math.max(0,stages.indexOf(PROCESSING_STAGE));
 for(let i=0;i<3;i++){const el=$('recProcessingStep'+(i+1));if(!el)continue;el.classList.toggle('is-done',i<at);el.classList.toggle('is-active',i===at)}
 const text={
  check:['受付内容を確認しています','営業日と人数を確認しています。'],
  send:age>=12?['受付システムの応答を待っています','混雑時は確認に時間がかかることがあります。']:['受付番号の発行を依頼しています','LINE通知の準備と受付処理の応答を待っています。'],
  verify:['受付結果を照合しています','通信の返事が遅いため、同じ受付IDで結果を確認しています。']
 }[PROCESSING_STAGE]||['受付内容を確認しています','受付情報を照合しています。'];
 if($('recProcessingTitle'))$('recProcessingTitle').textContent=text[0];
 if($('recProcessingDetail'))$('recProcessingDetail').textContent=text[1];
 if($('recProcessingWhy'))$('recProcessingWhy').textContent=PROCESSING_STAGE==='verify'
  ?'新しい受付は発行せず、同じ受付の結果だけを確認しています。'
  :age>=30?'受付番号が表示されるまで確定ではありません。重複送信を防いで確認しています。'
  :'二重受付や番号の取り違えを防ぐため、確認しています。';
 if($('recProcessingElapsed'))$('recProcessingElapsed').textContent=age+'秒経過';
}
function setProcessingStage(stage){
 if(!['check','send','verify'].includes(stage))return;
 PROCESSING_STAGE=stage;
 const panel=$('recProcessing');if(panel)panel.hidden=false;
 renderProcessing();
}
function startProcessing(){
 stopProcessing();
 PROCESSING_STARTED_AT=Date.now();
 setProcessingStage('check');
 PROCESSING_TIMER=setInterval(renderProcessing,1000);
 const panel=$('recProcessing');if(panel&&typeof panel.scrollIntoView==='function')panel.scrollIntoView({block:'nearest',behavior:'auto'});
}
function stopProcessing(){
 if(PROCESSING_TIMER){clearInterval(PROCESSING_TIMER);PROCESSING_TIMER=0}
 PROCESSING_STAGE='';PROCESSING_STARTED_AT=0;
 const panel=$('recProcessing');if(panel)panel.hidden=true;
}
function backendReady(){return Boolean(E.backendUrl&&/^https:\/\//.test(String(E.backendUrl)))}
function newRequestId(){try{return'v2_'+crypto.randomUUID()}catch{return'v2_'+Date.now()+'_'+Math.random().toString(36).slice(2)}}
function readPending(){try{const p=JSON.parse(localStorage.getItem(PENDING_KEY)||'null');if(!p||!p.requestId||Date.now()-Number(p.createdAt||0)>PENDING_TTL_MS){localStorage.removeItem(PENDING_KEY);return null}const phase=String(p.phase||'');if(!['prepared','dispatched','awaiting-result'].includes(phase)){localStorage.removeItem(PENDING_KEY);return null}return p}catch{try{localStorage.removeItem(PENDING_KEY)}catch{}return null}}
function recoverablePending(){const p=readPending();if(!p)return null;if(!['dispatched','awaiting-result'].includes(String(p.phase||''))){try{localStorage.removeItem(PENDING_KEY)}catch{}return null}return p}
function pendingFingerprint(body){return [body.operationalDate,body.mode,body.waitTypeId,body.adults,body.paidChildren,body.infants].map(v=>String(v??'')).join('|')}
function pendingSnapshot(body){return{operationalDate:body.operationalDate,mode:body.mode,waitTypeId:body.waitTypeId,adults:body.adults,paidChildren:body.paidChildren,infants:body.infants}}
function requestIdFor(body){const fingerprint=pendingFingerprint(body),old=readPending();if(old?.fingerprint===fingerprint){if(!old.body){try{localStorage.setItem(PENDING_KEY,JSON.stringify({...old,body:pendingSnapshot(body)}))}catch{}}return String(old.requestId)}const requestId=newRequestId();try{localStorage.setItem(PENDING_KEY,JSON.stringify({requestId,fingerprint,body:pendingSnapshot(body),phase:'prepared',createdAt:Date.now()}))}catch{}return requestId}
function setPendingPhase(requestId,phase){try{const p=readPending();if(!p||String(p.requestId)!==String(requestId))return;localStorage.setItem(PENDING_KEY,JSON.stringify({...p,phase:String(phase),updatedAt:Date.now(),...(phase==='dispatched'?{dispatchedAt:Date.now()}:{} )}))}catch{}}
function pendingBody(p=readPending()){if(!p)return null;if(p.body)return p.body;const a=String(p.fingerprint||'').split('|');if(a.length!==6)return null;return{operationalDate:a[0],mode:a[1],waitTypeId:a[2],adults:Number(a[3]),paidChildren:Number(a[4]),infants:Number(a[5])}}
function clearPending(requestId=''){try{const p=readPending();if(!requestId||!p||String(p.requestId)===String(requestId))localStorage.removeItem(PENDING_KEY)}catch{try{localStorage.removeItem(PENDING_KEY)}catch{}}}
async function withTimeout(promise,ms,message){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms)})])}finally{clearTimeout(timer)}}

async function fetchWithTimeout(url,options={},ms=GET_TIMEOUT_MS,message='通信がタイムアウトしました。'){
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),ms);
  try{return await fetch(url,{...options,signal:ctrl.signal})}
  catch(e){if(e?.name==='AbortError')throw Error(message);throw e}
  finally{clearTimeout(timer)}
}

async function gatewayGet(action,params={}){
  if(!backendReady())throw Error('NEW_GATEWAY_NOT_CONFIGURED');
  const u=new URL(E.backendUrl);u.searchParams.set('action',action);
  Object.entries(params).forEach(([k,v])=>u.searchParams.set(k,String(v??'')));u.searchParams.set('_',Date.now());
  const r=await fetchWithTimeout(u,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',headers:{Accept:'application/json'}},GET_TIMEOUT_MS,'受付状況の確認がタイムアウトしました。');
  let d;try{d=await r.json()}catch{throw Error(`Gateway response invalid (${r.status})`)}
  if(!r.ok&&action!=='requestStatus')throw Error(String(d?.error||`Gateway HTTP ${r.status}`));
  return d;
}

// requestStatus is answered only to the LINE user who owns the requestId.
async function requestStatusFor(id){
  if(!backendReady())throw Error('NEW_GATEWAY_NOT_CONFIGURED');
  let token='';try{token=String(window.liff?.getAccessToken?.()||'')}catch{}
  if(token.length<20)throw Error('LINE本人確認情報を取得できません。');
  const body=new URLSearchParams({action:'requestStatus',requestId:String(id||''),liffAccessToken:token});
  const r=await fetchWithTimeout(E.backendUrl,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8',Accept:'application/json'},body},GET_TIMEOUT_MS,'受付状況の確認がタイムアウトしました。');
  let d;try{d=await r.json()}catch{throw Error(`Gateway response invalid (${r.status})`)}
  return d;
}

async function pollRequest(id){
  const deadline=Date.now()+POLL_DEADLINE_MS;
  const waits=[350,650,1000,1500,2200,3000,4000];
  let i=0;
  while(Date.now()<deadline){
    await sleep(waits[Math.min(i,waits.length-1)]);i+=1;
    try{
      const r=await requestStatusFor(id);
      if(r&&r.found)return{...r,_requestId:id};
    }catch{}
  }
  const e=Error('受付結果を確認できません。AirWAIT側で成立している可能性があるため、新しい受付は行わないでください。');
  e.ambiguous=true;e.requestId=id;
  throw e;
}

async function post(action,body){
  const isCreate=action==='createReservation';
  const id=isCreate?requestIdFor(body):newRequestId(),payload={action,requestId:id,...body};
  const options={method:'POST',mode:'cors',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8',Accept:'application/json'},body:new URLSearchParams(Object.entries(payload).map(([k,v])=>[k,String(v??'')]))};
  let r;
  if(isCreate)setPendingPhase(id,'dispatched');
  try{
    r=await fetchWithTimeout(E.backendUrl,options,POST_TIMEOUT_MS,'受付送信の応答がタイムアウトしました。結果を確認します。');
  }catch{
    if(isCreate){setPendingPhase(id,'awaiting-result');setProcessingStage('verify')}
    return await pollRequest(id);
  }
  let d=null;try{d=await r.json()}catch{}
  if(d&&r.status!==202)return{...d,_requestId:id};
  if(isCreate){setPendingPhase(id,'awaiting-result');setProcessingStage('verify')}
  return await pollRequest(id);
}

function healthSupportsOfficialDevelop(h){
  if(!(h&&h.ok===true&&h.createRequiresVerifiedLiff===true&&h.createEnabled===true))return false;
  if(h.officialDevelopEnabled===true)return true;
  return Array.isArray(h.acceptedClientIds)&&h.acceptedClientIds.map(String).includes(String(E.channelId||''));
}
function lineState(){return typeof CTX?.lineState==='function'?CTX.lineState():{liffReady:false,inClient:false,booting:true}}
async function waitForLine(){let st=lineState();if(st.booting||!st.liffReady){await Promise.race([new Promise(resolve=>window.addEventListener('asoboon:v2-liff-ready',resolve,{once:true})),sleep(6000)]);st=lineState()}if(!st.liffReady)throw Error('LINE接続を確認できません。いったん閉じて開き直してください。');if(!st.inClient)throw Error('LINEミニアプリ内から開いてください。');if(!window.liff||!liff.isLoggedIn())throw Error('LINEログインを確認できません。')}
function developTestRule(){const t=E.developTestWaitType||{};if(E.environment!=='develop'||!t.waitTypeId)return null;return{waitTypeId:String(t.waitTypeId),label:String(t.label||'入場不可テスト'),detail:String(t.detail||'Developing専用テスト枠'),developTest:true}}
function isDevelopTestSlot(s){const t=developTestRule();return Boolean(t&&s&&String(s.waitTypeId)===String(t.waitTypeId))}
function usageAllowed(actual,{developTest=false}={}){const u=String(actual?.usageDispType||'');if(developTest)return !u||['01','02','KeyALL','KeySTORE_RECEPTION_ONLY'].includes(u);return !u||u==='01'||u==='02'||u==='KeyALL'||u==='KeySTORE_RECEPTION_ONLY'}
function buildSlots(waitTypes){const test=developTestRule(),configured=DEVELOP_TEST_ONLY?(test?[test]:[]):[...(S.day&&typeof R.slotsFor==='function'?R.slotsFor(S.day.businessType,S.mode):[])];return configured.map(rule=>{const actual=Array.isArray(waitTypes)?waitTypes.find(x=>String(x.waitTypeId||'')===String(rule.waitTypeId)):null;if(!actual)return null;if(rule.developTest){if(!usageAllowed(actual,{developTest:true}))return null;return{...rule,actual}}if(actual.dispFlg===false||!usageAllowed(actual))return null;return{...rule,actual}}).filter(Boolean)}
function nowJstTime(time){
 return new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(time));
}
function sameReceptionView(){return String(new URLSearchParams(location.search).get('view')||'home')==='reception'&&Boolean($('recSlots'))}
function cachedRemaining(){
 if(E.environment!=='production')return null;
 try{
   const v=JSON.parse(localStorage.getItem(CROWD_CACHE_KEY)||'null');
   if(!v||v.verifiedFresh!==true||!Array.isArray(v.details)||!Number.isFinite(v.savedAt))return null;
   if(Date.now()-v.savedAt<0||Date.now()-v.savedAt>CROWD_FRESH_MS)return null;
   if(String(v.operationalDate||'')!==String(S.day?.operationalDate||''))return null;
   if(String(v.businessType||'')!==String(S.day?.businessType||''))return null;
   return v;
 }catch{return null}
}
function readLineRemaining(waitTypeId){
 if(!Array.isArray(remainingDetails))return null;
 const name=LINE_REMAINING_NAMES[String(S.day?.businessType||'')]?.[String(waitTypeId||'')];
 if(!name)return null;
 const normalize=v=>String(v??'').normalize('NFKC').replace(/\s+/g,'').trim();
 const matches=remainingDetails.filter(row=>normalize(row?.detailedWaitType)===normalize(name));
 if(matches.length!==1||matches[0]?.reserveUnit!=='PERSON')return null;
 const row=matches[0],raw=row.remaining;
 if(typeof raw!=='number'&&!(typeof raw==='string'&&/^\d+$/.test(raw)))return null;
 const value=Number(raw);
 if(!Number.isSafeInteger(value)||value<0||value>350)return null;
 // Only an explicit verified 0 is safe: previous Workers turned null into 0.
 if(row.remainingVerified===false||(value===0&&row.remainingVerified!==true))return null;
 return value;
}
function updateRemainingInfo(){
 const panel=$('recRemainingInfo'),note=$('recRemainingNote'),button=$('recRemainingRefresh');
 if(!panel||!note)return;
 panel.hidden=DEVELOP_TEST_ONLY||!S.day||S.day.isClosed||!S.slots.length;
 if(panel.hidden)return;
 const known=S.slots.some(s=>readLineRemaining(s.waitTypeId)!==null);
 note.textContent=remainingLoading?'LINE受付の残り人数を確認中…'
   :known?'LINE受付の残り目安 ／ '+nowJstTime(remainingCheckedAt)+' 確認'
   :'残り人数を確認できません。回は選択できます。';
 if(button){
   const remaining=remainingLastAttempt>0?Math.max(0,CROWD_MANUAL_COOLDOWN_MS-(performance.now()-remainingLastAttempt)):0;
   button.disabled=remainingLoading||S.busy||S.locked||remaining>0;
   if(remainingCooldownTimer){clearTimeout(remainingCooldownTimer);remainingCooldownTimer=0}
   // The real clock may be frozen in tests; monotonic time also survives
   // wall-clock changes on customer devices.
   if(remaining>0&&!remainingLoading&&!S.busy&&!S.locked){
     remainingCooldownTimer=setTimeout(()=>{
       remainingCooldownTimer=0;
       if(sameReceptionView())updateRemainingInfo();
     },remaining+60);
   }
 }
}
async function loadRemaining({force=false,generation=S.generation}={}){
 if(force&&remainingLastAttempt>0&&performance.now()-remainingLastAttempt<CROWD_MANUAL_COOLDOWN_MS)return;
 if(E.environment!=='production'||DEVELOP_TEST_ONLY||remainingLoading||!S.day||S.day.isClosed||!S.slots.length||!sameReceptionView()||S.busy||S.locked)return;
 if(!force){
   const cached=cachedRemaining();
   if(cached){remainingDetails=cached.details;remainingCheckedAt=cached.savedAt;if(S.slots.some(s=>readLineRemaining(s.waitTypeId)!==null)){renderSlots();updateRemainingInfo();return}}
 }
 // A booking is never disabled based on a display-only crowd snapshot.
 remainingLoading=true;remainingLastAttempt=performance.now();updateRemainingInfo();
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),8000);
 try{
   const url=new URL(String(E.backendUrl));url.searchParams.set('action','crowdRemaining');if(force)url.searchParams.set('refresh','manual');
   const response=await fetch(url,{method:'GET',credentials:'omit',cache:'no-store',signal:ctrl.signal});
   const data=await response.json();
   if(!response.ok||data?.ok!==true||data?.stale===true||!Array.isArray(data.observedDetails))throw Error('CROWD_UNAVAILABLE');
   if(generation!==S.generation||!sameReceptionView())return;
   const fetchedAt=data.fetchedAt==null?Date.now():Date.parse(data.fetchedAt);
   if(!Number.isFinite(fetchedAt)||fetchedAt>Date.now()+5000||Date.now()-fetchedAt>CROWD_FRESH_MS)throw Error('CROWD_STALE');
   remainingDetails=data.observedDetails;
   remainingCheckedAt=fetchedAt;
 }catch{
   if(generation!==S.generation||!sameReceptionView())return;
   // Never preserve stale counts after an unsuccessful fresh request.
   remainingDetails=null;remainingCheckedAt=0;
 }finally{
   clearTimeout(timer);remainingLoading=false;
   if(generation===S.generation&&sameReceptionView()&&!S.busy&&!S.locked){renderSlots();updateRemainingInfo()}
 }
}
function renderSlots(){const el=$('recSlots');if(!el)return;const hasTest=S.slots.some(isDevelopTestSlot);if(S.day?.isClosed&&!hasTest){el.innerHTML='<div class="rec-status bad">本日は休館日です。</div>';return}if(!lineReceptionOpenNow()&&!hasTest){el.innerHTML=`<div class="rec-status warn">${esc(lineReceptionClosedText())}</div>`;scheduleLineOpen();return}if(!S.slots.length){el.innerHTML='<div class="rec-status warn">現在選択できる受付枠がありません。</div>';return}el.innerHTML=S.slots.map(s=>{
  const count=readLineRemaining(s.waitTypeId);
  const display=count===null?'確認中':count+'名';
  return `<button type="button" class="rec-slot ${S.slot?.waitTypeId===s.waitTypeId?'active':''}" data-rec-slot="${esc(s.waitTypeId)}" data-rec-available="1">
  <span class="rec-slot-main"><strong>${esc(s.developTest?'🧪 '+s.label:s.label)}</strong><small>${esc(s.actual?.waitTypeName||s.detail||'')}</small></span>
  ${E.environment!=='production'||DEVELOP_TEST_ONLY?'':`<span class="rec-slot-remaining ${count===null?'is-unknown':count===0?'is-zero':'is-known'}"><span>LINE受付 残り</span><b>${display}</b></span>`}
  </button>`;
 }).join('');updateRemainingInfo()}
function locationOk(){return LINE_STORE_ONLY||S.mode!=='onsite'||Boolean(S.location?.ok)}

function renderForm(){
  if(!$('recAdult'))return;
  $('recAdult').textContent=S.adult;$('recChild').textContent=S.child;$('recInfant').textContent=S.infant;
  $('recModeLabel').textContent=DEVELOP_TEST_ONLY?'Developingテスト':S.mode==='web'?'LINE受付':'LINE受付';$('recSlotLabel').textContent=S.slot?.label||'未選択';$('recPeopleTotal').textContent=total()+'名';$('recPrice').textContent=fmtYen(price());
  $('recWeb')?.classList.toggle('active',S.mode==='web');$('recOnsite')?.classList.toggle('active',S.mode==='onsite');if($('recLocation'))$('recLocation').hidden=S.mode!=='onsite';
  const peopleOK=validPeople(),msg=$('recPeopleMsg');msg.className='rec-status '+(peopleOK?'ok':'bad');msg.textContent=peopleOK?'この人数で受付できます。':`保護者1名につきお子さま3名まで、1組合計${maxTotal()}名までです。`;
  document.querySelectorAll('[data-rec-k]').forEach(b=>{if(S.busy||S.locked){b.disabled=true;return}const k=b.dataset.recK,d=+b.dataset.recD;if(d<0)b.disabled=k==='adult'?S.adult<=1||kids()>(S.adult-1)*kidsPerAdult():S[k]<=0;else b.disabled=total()>=maxTotal()||(k!=='adult'&&kids()>=S.adult*kidsPerAdult())});
  if($('recAgree'))$('recAgree').disabled=S.busy||S.locked;
  document.querySelectorAll('[data-rec-slot]').forEach(b=>{b.disabled=S.busy||S.locked});
  const testSelected=isDevelopTestSlot(S.slot),openNow=lineReceptionOpenNow()||testSelected;const permissionOK=!['checking','prompt','requesting','unavailable','failed'].includes(S.profilePermission);const ready=openNow&&peopleOK&&S.slot&&S.day&&S.agree&&locationOk()&&(!S.day.isClosed||testSelected)&&!S.busy&&!S.locked&&S.canCreate&&permissionOK;
  const submit=$('recSubmit');submit.disabled=!ready;submit.textContent=S.busy?'受付中…':!openNow?(lineReceptionBeforeOpen()?`受付は${lineOpenDisplay()}から`:'本日の受付は終了しました'):S.canCreate&&S.day?'受付を確定する':'受付確定（確認待ち）';
}

function distanceM(a,b,c,d){const Rm=6371000,rad=x=>x*Math.PI/180,x=rad(c-a),y=rad(d-b),q=Math.sin(x/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(y/2)**2;return 2*Rm*Math.atan2(Math.sqrt(q),Math.sqrt(1-q))}
async function checkLocation(){const txt=$('recLocationText'),btn=$('recLocationBtn');if(!navigator.geolocation){txt.textContent='この端末では位置情報を利用できません。';return}btn.disabled=true;txt.textContent='現在地を確認しています…';try{const p=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:10000,maximumAge:0}));const g=R.geofence||{},lat=+p.coords.latitude,lng=+p.coords.longitude,accuracy=+p.coords.accuracy,age=Math.max(0,Date.now()-Number(p.timestamp||Date.now())),distance=distanceM(+g.lat,+g.lng,lat,lng),ok=distance<=Number(g.radiusM||500)&&accuracy<=Number(g.maxAccuracyM||200)&&age<=Number(g.maxAgeMs||120000);S.location={ok,lat,lng,accuracy,timestamp:Number(p.timestamp||Date.now()),distance};txt.textContent=ok?`現在地OK：施設から約${Math.round(distance)}m / 精度 約${Math.round(accuracy)}m`:`LINE受付の範囲外です：距離 約${Math.round(distance)}m / 精度 約${Math.round(accuracy)}m`;txt.style.color=ok?'#1C8D89':'#563B32'}catch{S.location=null;txt.textContent='位置情報を確認できませんでした。位置情報の許可を確認してください。'}finally{btn.disabled=false;renderForm()}}

async function boot(){
  try{localStorage.removeItem(`asoboon_v2_official_web_handoff_${STORAGE_NS}_v1`)}catch{}
  stopProcessing();const gen=++S.generation;remainingDetails=null;remainingCheckedAt=0;remainingLoading=false;remainingLastAttempt=0;if(remainingCooldownTimer){clearTimeout(remainingCooldownTimer);remainingCooldownTimer=0}S.slot=null;S.day=null;S.waitTypes=null;S.health=null;S.canCreate=false;S.profilePermission='checking';S.profilePrompting=false;S.profileAutoPrompted=false;S.profileHelp='';S.location=null;S.agree=false;S.busy=false;S.locked=false;S.recovering=false;if($('recAgree'))$('recAgree').checked=false;
  const dayEl=$('recDay');if(dayEl)dayEl.innerHTML='<span><small>営業区分</small><strong>確認中</strong></span><b>—</b>';
  status('LINE接続・営業カレンダー・受付枠を確認しています…');showProfileConsent();renderForm();void beginProfileConsent(gen);

  const lineTask=withTimeout(waitForLine(),7500,'LINE接続の確認に時間がかかっています。いったん閉じて開き直してください。');
  const dayTask=typeof D.getCurrent==='function'?withTimeout(D.getCurrent({force:true}),12000,'営業カレンダーの取得がタイムアウトしました。'):Promise.reject(Error('営業カレンダー機能を読み込めませんでした。'));
  const gatewayTask=backendReady()?withTimeout(Promise.all([gatewayGet('health'),gatewayGet('waitTypes')]),9000,'受付枠の取得がタイムアウトしました。'):Promise.reject(Error('新Gatewayが設定されていません。'));
  const [lineResult,dayResult,gatewayResult]=await Promise.allSettled([lineTask,dayTask,gatewayTask]);
  if(gen!==S.generation)return;

  const lineOK=lineResult.status==='fulfilled';
  const dayOK=dayResult.status==='fulfilled';
  const gatewayOK=gatewayResult.status==='fulfilled';

  if(dayOK){
    const day=dayResult.value;S.day=day;
    if(dayEl)dayEl.innerHTML=`<span><small>${esc(fmtDate(day.operationalDate))} の営業</small><strong>${esc(day.businessType)}</strong></span><b>${esc(day.isClosed?'休館':day.durationLabel)}</b>`;
  }else if(dayEl){
    dayEl.innerHTML='<span><small>営業区分</small><strong>取得できません</strong></span><b>要再確認</b>';
    console.warn('business day unavailable',dayResult.reason);
  }

  if(gatewayOK){
    const [h,w]=gatewayResult.value;S.health=h;S.waitTypes=w&&w.ok&&Array.isArray(w.waitTypes)?w.waitTypes:null;
  }else{
    console.warn('new gateway read unavailable',gatewayResult.reason);
  }

  S.canCreate=Boolean(lineOK&&dayOK&&gatewayOK&&E.featureFlags?.receptionCreate===true&&healthSupportsOfficialDevelop(S.health));
  S.slots=buildSlots(S.waitTypes);if(DEVELOP_TEST_ONLY&&S.slots.length===1)S.slot=S.slots[0];renderSlots();renderForm();
  if(dayOK&&gatewayOK&&lineReceptionOpenNow()&&!S.day?.isClosed&&!DEVELOP_TEST_ONLY&&S.slots.length)void loadRemaining({generation:gen});
  const pending=recoverablePending();
  if(pending?.requestId&&lineOK&&dayOK&&gatewayOK){S.locked=true;renderForm();status('前回の受付結果を確認しています。新しい受付は行わないでください。','warn');void recoverAmbiguous(String(pending.requestId));return}
  if(dayOK&&!S.day?.isClosed&&!lineReceptionOpenNow()&&!DEVELOP_TEST_ONLY){S.canCreate=false;renderSlots();renderForm();status(lineReceptionClosedText(),'warn');scheduleLineOpen();return}

  const hasTest=S.slots.some(isDevelopTestSlot);
  if(!lineOK){status(String(lineResult.reason?.message||lineResult.reason||'LINE接続を確認できません。'),'bad');return}
  if(!gatewayOK){status(`受付枠を取得できませんでした。${String(gatewayResult.reason?.message||gatewayResult.reason||'')}`,'bad');return}
  if(!dayOK){status(hasTest?'営業区分を取得できません。🧪「入場不可テスト」は表示確認できますが、受付確定は安全のため停止しています。':'営業区分を取得できません。受付確定は安全のため停止しています。','warn');return}
  if(DEVELOP_TEST_ONLY&&!S.slots.length){status('Developingテスト枠を確認できません。受付は送信していません。','bad');return}
  if(DEVELOP_TEST_ONLY&&S.canCreate&&hasTest){status('🧪 「入場不可テスト」で受付動作を確認できます。','ok');return}
  if(S.day?.isClosed&&hasTest){status('本日は休館日です。🧪 Developingテスト枠のみ確認できます。','warn');return}
  if(S.day?.isClosed){status('本日は休館日です。','warn');return}
  if(!S.slots.length){status(S.mode==='web'?'現在受付できるLINE受付枠がありません。AirWAITの受付状況をご確認ください。':'現在受付できる枠がありません。AirWAITの受付状況をご確認ください。','warn');return}
  if(S.canCreate&&hasTest){status('🧪 Developing：利用可能なテスト枠を選んで実受付テストできます。','warn');return}
  if(S.canCreate){status('LINE本人確認・営業日・Gateway接続を確認しました。受付できます。','ok');return}
  status('受付に必要な確認が完了していないため、最終確定を停止しています。','warn');
}

function saveConfirmed(rec){try{localStorage.setItem(CACHE_KEY,JSON.stringify({...rec,cachedAt:Date.now()}));localStorage.setItem(CALL_KEY,JSON.stringify({businessDate:rec.businessDate,receiptNo:String(rec.receiptNo),cachedAt:Date.now()}))}catch{}}
function confirmedRecord(r,meta={}){const adults=Number(meta.adults??S.adult??1),paidChildren=Number(meta.paidChildren??S.child??0),infants=Number(meta.infants??S.infant??0),waitTypeId=String(r.waitTypeId||meta.waitTypeId||S.slot?.waitTypeId||''),slot=S.slots.find(x=>String(x.waitTypeId)===waitTypeId);return{reserveId:r.reserveId,receiptNo:r.receiptNo,businessDate:String(r.businessDate||meta.operationalDate||S.day?.operationalDate||''),businessType:String(S.day?.businessType||''),mode:String(meta.mode||S.mode||'web'),waitTypeId,waitTypeLabel:String(slot?.label||S.slot?.label||''),adults,paidChildren,infants,totalPeople:adults+paidChildren+infants,totalPrice:typeof R.priceFor==='function'?R.priceFor({adult:adults,child:paidChildren,infant:infants}):adults*600+paidChildren*900+(infants>0?900:0),source:`asoboon-miniapp-v2-${STORAGE_NS}`}}
function completeConfirmed(r,meta={}){stopProcessing();const rec=confirmedRecord(r,meta);saveConfirmed(rec);clearPending(r?._requestId||readPending()?.requestId||'');S.locked=false;S.busy=false;S.recovering=false;const result=$('recResult');if(result){result.hidden=false;result.innerHTML=`<div class="rec-result"><strong>${esc(rec.receiptNo)}</strong><span>${r?.alreadyExists?'以前の受付番号（新規発行なし）':'受付番号 / 受付が完了しました'}</span></div>`}status(r?.alreadyExists?'前の受付番号がまだ有効です。新しい番号は発行していません。呼出状況をご確認ください。':'受付が完了しました。呼出状況へ移動します。',r?.alreadyExists?'warn':'ok');renderForm();if(!r?.alreadyExists&&typeof CTX?.go==='function')setTimeout(()=>CTX.go('callstatus',{replace:true}),250)}
function bindAmbiguousRetry(requestId){const btn=$('recResult')?.querySelector?.('[data-rec-check-result]');if(btn)btn.addEventListener('click',()=>void recoverAmbiguous(requestId))}
function showRecoveryPanel(requestId,title='受付結果を確認しています。',message='同じ受付の結果だけを再確認します。受付の再送はしません。'){const id=String(requestId||'');stopProcessing();const result=$('recResult');if(!result)return;result.hidden=false;result.innerHTML='<div class="rec-lock"><strong>'+esc(title)+'</strong><br>'+esc(message)+(id?'<button class="rec-retry" type="button" data-rec-check-result>受付結果を再確認</button>':'')+'</div>';if(id)bindAmbiguousRetry(id)}
function lockAmbiguous(requestId=''){const id=String(requestId||readPending()?.requestId||'');S.locked=true;S.busy=false;showRecoveryPanel(id,'受付結果を確認しています。新しい受付は行わないでください。','同じ受付の結果だけを再確認します。受付の再送はしません。');status('受付結果を安全に確認しています。新しい受付は行わないでください。','warn');renderForm();if(id)setTimeout(()=>void recoverAmbiguous(id),250)}
async function recoverAmbiguous(requestId){const id=String(requestId||'');if(!id||S.recovering)return;S.recovering=true;showRecoveryPanel(id,'前回の受付結果を確認しています。','新しい受付は行わず、同じ受付の結果だけを確認しています。');status('前回の受付結果を再確認しています。新しい受付は行わないでください。','warn');try{const r=await pollRequest(id);if(r&&r.ok&&r.stored&&r.receiptNo&&r.reserveId){completeConfirmed(r,pendingBody());return}if(r?.found&&r?.ambiguous===true){if(DEVELOP_TEST_ONLY&&String(pendingBody()?.waitTypeId||'')===String(E.developTestWaitType?.waitTypeId||'')){clearPending(id);S.locked=false;S.busy=false;showRecoveryPanel('','前回のテスト受付は確定できませんでした。','Developingテストのため、もう一度受付を試せます。');status('前回のテスト受付は確定できませんでした。もう一度お試しください。','warn');renderForm();return}S.locked=true;showRecoveryPanel(id,'受付処理を確認しています。','同じ受付の結果確認を続けています。新しい受付は作らないでください。');status('受付処理の確認に時間がかかっています。新しい受付は行わないでください。','warn');renderForm();return}if(r?.found&&r?.ambiguous!==true&&r?.ok===false){clearPending(id);S.locked=false;S.busy=false;status(friendlyError(r?.error||'受付は成立していません。内容を確認してもう一度お試しください。'),'bad');renderForm();return}S.locked=true;showRecoveryPanel(id,'受付結果を自動で確定できませんでした。','新しい受付は行わず、下のボタンから同じ受付結果を再確認してください。');status('受付結果を自動で確定できませんでした。下の「受付結果を再確認」をお試しください。','bad');renderForm()}catch{S.locked=true;showRecoveryPanel(id,'まだ受付結果を確認できません。','新しい受付は行わず、下のボタンから同じ受付結果を再確認してください。');status('まだ受付結果を確認できません。下の「受付結果を再確認」をお試しください。','warn');renderForm()}finally{S.recovering=false;bindAmbiguousRetry(id)}}
function lockNotificationAmbiguous(requestId){stopProcessing();clearPending(requestId);S.locked=true;S.busy=false;const result=$('recResult');if(result){result.hidden=false;result.innerHTML='<div class="rec-lock"><strong>LINE呼出通知の準備結果を確認できませんでした。</strong><br>AirWAITへの受付送信は行っていません。ミニアプリをいったん完全に閉じて、開き直してから受付してください。</div>'}status('LINE通知の準備結果が不明です。再送せず、ミニアプリを開き直してください。','bad');renderForm()}

async function submit(){
  if($('recSubmit')?.disabled||S.busy||S.locked||!S.slot||!S.day||!S.canCreate)return;
  if(!lineReceptionOpenNow()&&!DEVELOP_TEST_ONLY){status(lineReceptionClosedText(),'warn');renderForm();scheduleLineOpen();return}
  const seq=++S.submitSeq;
  S.busy=true;startProcessing();status('受付内容を最終確認しています…','warn');renderForm();
  const watchdog=setTimeout(()=>{if(seq===S.submitSeq&&S.busy)lockAmbiguous(readPending()?.requestId||'')},SUBMIT_WATCHDOG_MS);
  try{
    const today=typeof D.operationalDate==='function'?D.operationalDate():'';
    if(!today||today!==S.day.operationalDate)throw Error('営業日が切り替わりました。もう一度受付画面を開いてください。');
    if(S.day.isClosed)throw Error('本日は休館日です。');
    if(!LINE_STORE_ONLY&&S.mode==='onsite'&&!locationOk())throw Error('現在地の確認が必要です。');
    if(['checking','prompt','requesting','unavailable','failed'].includes(S.profilePermission))throw Error('LINEプロフィールの利用許可が必要です。承認画面で許可してください。');
     const token=String(liff.getAccessToken()||'');
    if(token.length<20)throw Error('LINE本人確認情報を取得できません。');
    const loc=LINE_STORE_ONLY?{}:(S.location||{});
    status('受付番号の発行を依頼しています…','warn');setProcessingStage('send');
    const r=await post('createReservation',{mode:S.mode,adults:S.adult,paidChildren:S.child,infants:S.infant,waitTypeId:S.slot.waitTypeId,operationalDate:S.day.operationalDate,liffAccessToken:token,latitude:loc.lat||'',longitude:loc.lng||'',accuracy:loc.accuracy||'',locationTimestamp:loc.timestamp||''});
    if(seq!==S.submitSeq||S.locked)return;
    if(r?.notificationAmbiguous){lockNotificationAmbiguous(r?._requestId);return}
    if(r?.ambiguous||/AMBIGUOUS|RESULT_UNKNOWN|MANUAL_REVIEW/.test(String(r?.error||r?.message||''))){lockAmbiguous(r?._requestId||readPending()?.requestId||'');return}
    if(!(r&&r.ok&&r.stored&&r.receiptNo&&r.reserveId&&String(r.businessDate||'')===S.day.operationalDate)){clearPending(r?._requestId);const reason=String(r?.errorCode||r?.error||'');const error=Error(friendlyError(reason||'受付結果が不正です。'));error.code=reason;throw error}
    completeConfirmed(r,{operationalDate:S.day.operationalDate,mode:S.mode,waitTypeId:S.slot.waitTypeId,adults:S.adult,paidChildren:S.child,infants:S.infant});
  }catch(e){
    if(seq!==S.submitSeq)return;
    if(e?.ambiguous){lockAmbiguous(e?.requestId||readPending()?.requestId||'');return}
    const errorText=String(e?.message||e);
     stopProcessing();S.busy=false;status(errorText,'bad');renderForm();
     // A server-side scope error may occur even when a local check was stale.
     // Re-query, then show the official native consent screen if genuinely missing.
     if(/LINE_PROFILE_(INVALID|REAUTHORIZE|SCOPE_REQUIRED|FAILED)/.test(String(e?.code||''))){
       const generation=S.generation;
       void queryProfilePermission(generation).then(permission=>{
         if(permission==='prompt'&&window.liff?.isInClient?.())void promptProfilePermission({automatic:true});
       });
     }
  }finally{
    clearTimeout(watchdog);
  }
}

function setMode(mode){if(S.busy||S.locked)return;S.mode=mode==='onsite'?'onsite':'web';S.slot=null;S.location=null;S.slots=buildSlots(S.waitTypes);renderSlots();renderForm()}
function mount(ctx){CTX=ctx||{};$('recProfileConsentButton')?.addEventListener('click',()=>{void promptProfilePermission()});$('recWeb')?.addEventListener('click',()=>setMode('web'));$('recOnsite')?.addEventListener('click',()=>setMode('onsite'));$('recLocationBtn')?.addEventListener('click',checkLocation);$('recAgree')?.addEventListener('change',e=>{if(S.busy||S.locked){e.target.checked=S.agree;return}S.agree=Boolean(e.target.checked);renderForm()});$('recSubmit')?.addEventListener('click',submit);$('recRemainingRefresh')?.addEventListener('click',()=>void loadRemaining({force:true}));document.querySelector('.view')?.addEventListener('click',e=>{if(S.busy||S.locked)return;const slot=e.target.closest?.('[data-rec-slot]');if(slot){S.slot=S.slots.find(x=>String(x.waitTypeId)===String(slot.dataset.recSlot))||null;renderSlots();renderForm();return}const b=e.target.closest?.('[data-rec-k]');if(!b||b.disabled)return;const k=b.dataset.recK,d=Number(b.dataset.recD),prev={adult:S.adult,child:S.child,infant:S.infant};S[k]=Math.max(k==='adult'?1:0,Number(S[k])+d);if(!validPeople())Object.assign(S,prev);renderForm()});renderForm();void boot()}
window.ASOBOON_V2_RECEPTION=Object.freeze({version:'2.1.0-dispatch-proof',render,mount});
})();