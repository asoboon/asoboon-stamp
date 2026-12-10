(()=>{'use strict';
const E=window.ASOBOON_V2_ENV||{},F=E.featureFlags||{},D=window.ASOBOON_V2_BUSINESS_DAY||{},R=window.ASOBOON_V2_RULES||{},root=document.getElementById('app');if(!root)return;
const OPERATIONAL_FALLBACKS=E.operationalFallbacks||{},O=window.ASOBOON_OPERATING_PROFILES||{};
const RECEPTION_FALLBACK_ACTIVE=OPERATIONAL_FALLBACKS.enabled===true&&F.receptionCreate!==true&&Boolean(OPERATIONAL_FALLBACKS.receptionUrl);
const RES_KEY='asoboon_v2_current_reservation_production_v1';
const CALL_STATUS_CACHE_KEY='asoboon_v2_callstatus_production_v1';
const CROWD_CACHE_KEY='asoboon_v2_crowd_snapshot_production_v1';
const LAST_CROWD_KEY='asoboon_v2_last_verified_crowd_day_v1';
const TIMEGUIDE_KEY='asoboon_v2_timeguide_production_v1';
const ASSET_BASE=String(E.assetBase||'./');
const SITE_BASE=String(E.siteBase||'../../');
const resolveHref=(base,path)=>{try{return new URL(String(path||''),new URL(base,location.href)).href}catch{return String(path||'')}};
const assetHref=path=>resolveHref(ASSET_BASE,path);
const siteHref=path=>resolveHref(SITE_BASE,path);
const CROWD_CACHE_MAX_AGE_MS=90*1000;
const CROWD_STALE_MS=9e4;
let crowdPollTimer=0,crowdStale=false,crowdRetryAt=0,crowdManualAt=0,crowdClosed=false;
let crowdHiddenConfirmed=false,crowdPublicFlags=null,crowdFlagsDate='';
let publicReception={verified:false,source:'initial',slots:[]};
function scheduleCrowd(){
clearTimeout(crowdPollTimer);crowdPollTimer=0;
if(currentView()!=='home'||day?.isClosed||(crowdClosed&&publicReception?.verified!==true))return;
const now=Date.now(),wait=crowdRetryAt>now?Math.min(30000,crowdRetryAt-now):crowdAt?(crowdReadOnly()?180e3:30e3):15e3
crowdPollTimer=setTimeout(()=>{crowdPollTimer=0;fetchCrowd(true)},wait)
}
function prefetchCrowd(){
if(earlyCrowd||!E.backendUrl||document.hidden||currentView()!=='home')return;
const date=D.operationalDate?.(),hour=nowJst().minutes;
if(!date||hour<420||hour>1085||new Date(date+'T00:00:00Z').getUTCDay()===2)return;
const cached=readCrowdCache();if(cached?.verifiedFresh&&cached.operationalDate===date&&Date.now()-cached.savedAt<30000)return;
const url=new URL(E.backendUrl);url.searchParams.set('action','crowdRemaining');
const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),8000);
const job=fetch(url,{cache:'no-store',signal:ctrl.signal}).then(async response=>({response,data:await response.json()})).catch(error=>({error})).finally(()=>clearTimeout(timeout));
earlyCrowd={date,at:Date.now(),job};
}
const ONSITE_CROWD_NAMES=Object.freeze({
'平日':Object.freeze({'0024':'すぐ入場受付【平日】','0027':'14時から【平日】'}),
'平日特定日':Object.freeze({'0036':'10時15分から【平日特定日】','0038':'13時45分から【平日特定日】'}),
'土日祝日':Object.freeze({'0030':'10時25分頃入場【土休日特定日】','0032':'12時50分頃入場【土休日特定日】','0034':'15時15分頃入場時間【土休日特定日】'})
});

const COPY={ja:{loading:'読み込み中',today:'',hours:'利用時間',close:'閉館',guide:'利用案内',fun:'ASOBooNを楽しむ',first:'初めての方',firstSub:'受付の流れ',price:'料金',priceSub:'大人600円・子ども900円',parking:'アクセス',parkingSub:'駐車場と道順',rules:'館内ルール',rulesSub:'遊ぶ前に確認',entry:'一時退場・再入場',entrySub:'外出するときはこちら',game:'ミニゲーム',fortune:'おみくじ',stamp:'スタンプ',soon:'準備中'}};
const T=COPY.ja,icons={calendar:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16M8 14h2M14 14h2M8 17h2"/>',ticket:'<path d="M5 7.5A2.5 2.5 0 0 0 7.5 5h9A2.5 2.5 0 0 0 19 7.5v1a2.5 2.5 0 0 0 0 5v1A2.5 2.5 0 0 0 16.5 17h-9A2.5 2.5 0 0 0 5 14.5v-1a2.5 2.5 0 0 0 0-5z"/><path d="M12 7v10"/>',queue:'<circle cx="8" cy="8" r="2.5"/><circle cx="16" cy="8" r="2.5"/><path d="M3.5 18c.5-3.5 2-5 4.5-5s4 1.5 4.5 5M12 14c1-.8 2-1 3.3-1 2.7 0 4.3 1.6 4.7 5"/>',bell:'<path d="M6 16h12l-1.5-2v-3a4.5 4.5 0 0 0-9 0v3zM10 19h4"/>',clock:'<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',person:'<circle cx="12" cy="8" r="3"/><path d="M6 20c.4-4 2.4-6 6-6s5.6 2 6 6"/>',yen:'<path d="m7 5 5 7 5-7M8 12h8M8 15h8M12 12v7"/>',parking:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/>',check:'<path d="M7 4h10v16H7zM9 9l1.5 1.5L14 7M9 15h6"/>',door:'<path d="M5 20V4h11v16M9 12h10M16 9l3 3-3 3"/>',game:'<path d="M7 9h10l3 7a2 2 0 0 1-3 2l-2-2H9l-2 2a2 2 0 0 1-3-2zM8 12v3M6.5 13.5h3M16 12h.01M18 14h.01"/>',fortune:'<path d="M7 4h10v16H7zM9 7h6M10 11h4M9 16h6"/>',quest:'<path d="M5 15h14l-1.5-5.5h-2.2L13.8 7h-4L8.2 9.5H6.5z"/><circle cx="8" cy="16" r="2"/><circle cx="16" cy="16" r="2"/><path d="M9 9.5h5.8M4 13h2M18 13h2"/>',alert:'<path d="M12 4 3.5 19h17zM12 9v4M12 16h.01"/>',arrow:'<path d="m9 6 6 6-6 6"/>'};
const svg=k=>`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icons[k]||icons.check}</svg>`;
const CROWD_SETTINGS=Object.freeze({CAPACITY:350,IDS:Object.freeze({'平日':Object.freeze(['0024','0027']),'平日特定日':Object.freeze(['0036','0038']),'土日祝日':Object.freeze(['0030','0032','0034'])})});
let latest=window.ASOBOON_HOME_STATUS_SNAPSHOT||null,day=null,displayDay=null,dayError='',dayLoading=false,lastHero='',crowdSlots=null,crowdDetails=[],crowdError='',crowdAt=0,crowdLoading=false;
let earlyCrowd=null;
const params=()=>new URLSearchParams(location.search),currentView=()=>String(params().get('view')||'home'),feature=n=>F[n]===true,esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])),setText=(el,text)=>{if(el&&el.textContent!==text)el.textContent=text};
function nowJst(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return{date:`${p.year}-${p.month}-${p.day}`,minutes:Number(p.hour)*60+Number(p.minute)}}
function clockMinutes(v){const m=String(v||'').match(/^(\d{1,2}):(\d{2})$/);return m?Number(m[1])*60+Number(m[2]):NaN}
function closingPreview(){
 const n=nowJst(),rule=businessForBoard(),close=clockMinutes(rule?.closingTime);
 return n.minutes>=Math.min(1080,Number.isFinite(close)&&close>0?close:1080);
}
function tomorrowISO(){const d=new Date(nowJst().date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)}
function tomorrowHeading(){const d=tomorrowISO();return '明日 '+fmtDate(d)+'（'+'日月火水木金土'[new Date(d+'T12:00:00Z').getUTCDay()]+'）'}
let nextDay=null,nextDayKey='',nextFetchAt=0,nextFetching=null;
function tomorrowRule(){return nextDay?.operationalDate===tomorrowISO()&&nextDay?.ok===true?nextDay:null}
async function loadTomorrow(){
 if(!closingPreview()||typeof D.getByDate!=='function')return;
 const date=tomorrowISO();
 if(nextDayKey===date&&nextFetching)return nextFetching;
 if(nextDayKey===date&&Date.now()-nextFetchAt<120000)return;
 nextDayKey=date;nextFetchAt=Date.now();nextDay=null;
 const task=(async()=>{
  try{
   const result=await Promise.race([D.getByDate(date),new Promise((_,reject)=>setTimeout(()=>reject(Error('TOMORROW_DAY_TIMEOUT')),6500))]);
   if(result?.ok===true&&result.operationalDate===date)nextDay=result;
  }catch{}
  finally{if(currentView()==='home'){patchToday();renderSlots();lastHero='';renderHero(latest||{kind:'none'})}}
 })();
 nextFetching=task;
 try{await task}finally{if(nextFetching===task)nextFetching=null}
}

function lineReceptionOpenClock(){return String(R.lineReceptionOpen||R.onsiteOpen||'09:30')}
function lineReceptionOpenDisplay(){const m=lineReceptionOpenClock().match(/^(\d{1,2}):(\d{2})$/);return m?`${Number(m[1])}:${m[2]}`:lineReceptionOpenClock()}
function lineReceptionOpenMinutes(){const n=clockMinutes(lineReceptionOpenClock());return Number.isFinite(n)?n:570}
function airwaitWebReceptionUrl(){
if(!O.web?.(businessForBoard(),nowJst().date))return'';
try{
const url=new URL(String(OPERATIONAL_FALLBACKS.receptionUrl||''));
return url.protocol==='https:'&&url.hostname==='airwait.jp'&&url.pathname==='/WCSP/storeDetail'?url.href:'';
}catch{return''}
}
function availability(){if(dayError)return{type:'error',title:'営業情報を取得できません',message:'営業日カレンダーをご確認ください。'};const today=businessForBoard();if(!today)return day?.ok||displayDay?.ok?{type:'error',title:'今日の営業情報を確認できません',message:'営業日カレンダーをご確認ください。'}:{type:'loading',title:T.loading,message:'営業情報を取得しています。'};const now=nowJst();if(today.isClosed)return{type:'closed',title:'本日は休館日です',message:'次の営業日にお待ちしています。'};const close=clockMinutes(today.closingTime);if(Number.isFinite(close)&&now.minutes>=close)return{type:'ended',title:'本日の営業は終了しました',message:'次の営業日にお待ちしています。'};if(publicReception?.source==='initial')return{type:'loading',title:'受付枠を確認しています',message:'Airウェイトの公開枠を照合しています。'};
if(publicReception?.verified===false)return{type:'error',title:'受付枠の情報を再確認しています',message:'自動で再確認します。'};
if(publicReception?.verified===true){
 const profile=O.resolve?.(today,now.date);
 const slots=(publicReception.slots||[]).filter(s=>O.expectedChannel?.(profile,String(s.waitTypeId))?.usage===s.usageDispType);
 const lineRules=R.slotsFor(String(today.businessType||''),'onsite')||[];
 const lineAvailable=now.minutes>=lineReceptionOpenMinutes()&&publicReception.isOpen===true&&(slots.some(x=>x.usageDispType==='KeySTORE_RECEPTION_ONLY'&&
   lineRules.some(r=>String(r.waitTypeId)===String(x.waitTypeId))&&x.remainingVerified===true&&x.remaining>0)||window.ASOBOON_VERIFIED_ONSITE_AVAILABLE===true);
 const webAvailable=now.minutes>=420&&publicReception.acceptingOnline===true&&
   slots.some(x=>x.usageDispType==='KeyONLINE_RECEPTION_ONLY'&&x.remainingVerified===true&&x.remaining>0);
 if(webAvailable&&!lineAvailable)return{type:'web-public',title:'WEB受付の公開枠があります',message:'入場対象日と受付可否はAirウェイトでご確認ください。'};
 if(!webAvailable&&!lineAvailable)return{type:'ended',title:'現在受付できる枠はありません',message:'受付枠をご確認ください。'};
}
if(crowdHiddenConfirmed)return{type:'ended',title:'公開中の受付枠はありません',message:'WEB・LINEの受付は現在停止しています。'};if(RECEPTION_FALLBACK_ACTIVE)return{type:'open',fallback:true};if(now.minutes<lineReceptionOpenMinutes())return{type:'before',title:`LINE当日受付は${lineReceptionOpenDisplay()}から`,message:'開始時刻までお待ちください。'};return{type:'open'}}
function round5(x){return Math.max(5,Math.round(x/5)*5)}function eta(n){if(n<=5)return'まもなく';const c=Math.max(1,n*.30);if(c<=4)return'約5分以内';let lo=round5(c*.83),hi=round5(c*1.17);if(hi<=lo)hi=lo+5;return`約${lo}〜${hi}分`}
function action(view,label,tone='neutral'){return `<button class="v38-action ${tone}" type="button" data-v7-view="${view}"><span>${esc(label)}</span>${svg('arrow')}</button>`}
function guide(kind,title,sub,view,panel=''){return `<button class="v38-guide-card ${kind}" type="button" data-v7-view="${view}"${panel?` data-v7-panel="${panel}"`:''}><span class="v38-icon">${svg(kind)}</span><span><strong>${title}</strong><small>${sub}</small></span>${svg('arrow')}</button>`}
function baseHome(){return `<section class="home-shell v38-home" aria-label="ASOBooN HOME"><section id="v38Hero" class="v38-hero loading"><div class="v38-hero-icon">${svg('clock')}</div><div><h1>${T.loading}</h1><p>お待ちください。</p></div></section><section class="v38-today-section"><button id="v38Today" class="v38-today" type="button" data-v7-view="timeguide" aria-label="本日の営業と利用時間"><span>${svg('clock')}<small>営業</small><strong>${T.loading}</strong></span><span><small>${T.hours}</small><strong>—</strong></span><span><small>${T.close}</small><strong>—</strong></span>${svg('arrow')}</button><section id="v38Slots" class="v38-slots" aria-live="polite"></section></section><section class="v38-quick-tools" aria-label="よく使う機能"><button id="v38TimeguideShortcut" class="v38-timeguide-cta" type="button" data-v7-view="timeguide"><span class="v38-quick-icon">${svg('clock')}</span><span><small data-timeguide-eyebrow>利用中にも便利</small><strong data-timeguide-title>アソブーンタイマー</strong><em data-timeguide-summary>遊べる時間の目安を表示</em></span>${svg('arrow')}</button></section><section class="v38-calendar-section v38-business-calendar-section"><h2>営業日カレンダー</h2><a class="v38-calendar-card" href="${assetHref('business-calendar.html')}" data-external="1"><span class="v38-calendar-icon">${svg('calendar')}</span><span><small>定休日・臨時変更を確認</small><strong>営業日カレンダー</strong><em>今日から翌月までの予定</em></span>${svg('arrow')}</a></section><section id="v38Surprise" class="v38-surprise-section" hidden aria-live="polite"></section><section class="v38-calendar-section"><h2>イベントカレンダー</h2><a class="v38-calendar-card" href="${assetHref('event-calendar.html')}" data-external="1"><span class="v38-calendar-icon">${svg('calendar')}</span><span><small>今月の予定</small><strong>今月のイベントを見る</strong><em>開催予定をまとめてチェック</em></span>${svg('arrow')}</a></section><section class="v38-calendar-section v38-access-section" aria-label="アクセス"><h2>アクセス</h2><button class="v38-calendar-card v38-access-card" type="button" data-v7-view="parking" aria-label="駐車場・アクセスを見る"><span class="v38-calendar-icon">${svg('parking')}</span><span><small>一般道・首都高から選べる</small><strong>駐車場・アクセスを見る</strong><em>5か所の駐車場と道順を確認</em></span>${svg('arrow')}</button></section><section class="v38-first-shortcut" aria-label="初めての方"><div class="v38-guide-grid">${guide('person',T.first,T.firstSub,'first')}</div></section><footer class="v38-legal" aria-label="運営・お問い合わせ・プライバシー情報"><span>運営：株式会社コマーム</span><a href="https://comaam.jp/privacy-policy/" target="_blank" rel="noopener noreferrer" data-external="1">個人情報保護方針</a></footer></section>`}
function fmtDate(value){const raw=String(value||'').trim(),m=raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return raw||'—';return `${Number(m[2])}月${Number(m[3])}日`}
function reservationInfo(receipt=''){let rec=null;try{rec=JSON.parse(localStorage.getItem(RES_KEY)||'null')}catch{}if(!rec)return null;if(receipt&&rec.receiptNo&&String(rec.receiptNo)!==String(receipt))return null;return rec}
function peopleBreakdown(rec){if(!rec)return'—';const a=Number(rec.adults),c=Number(rec.paidChildren),i=Number(rec.infants);if(![a,c,i].every(Number.isFinite))return'—';const parts=[`おとな ${a}名`];if(c>0)parts.push(`こども ${c}名`);if(i>0)parts.push(`0〜5か月 ${i}名`);return parts.join('・')}
function reservationCard(receipt=''){const rec=reservationInfo(receipt),number=String(receipt||rec?.receiptNo||'—'),date=fmtDate(rec?.businessDate||'—'),people=peopleBreakdown(rec);return `<div class="v38-reservation-card" aria-label="受付情報"><div class="v38-reservation-item receipt"><small>受付番号</small><strong>${esc(number)}</strong></div><div class="v38-reservation-item"><small>利用日</small><strong>${esc(date)}</strong></div><div class="v38-reservation-item people"><small>人数内訳</small><strong>${esc(people)}</strong></div></div>`}
function stateLabel(text){return `<div class="v38-state-label">${esc(text)}</div>`}
function heroMarkup(data={}){
if(E.environment==='production'){
const opDate=nowJst().date;
const isTodaysReceipt=key=>{try{const item=JSON.parse(localStorage.getItem(key)||'null');return Boolean(item?.receiptNo&&String(item.businessDate||'')===opDate)}catch{return false}};
const saved=isTodaysReceipt(RES_KEY)||isTodaysReceipt(CALL_STATUS_CACHE_KEY);
const a=availability();
if(closingPreview()){
 const t=tomorrowRule(),heading=tomorrowHeading();
 const detail=!t?'営業予定を確認しています。':t.isClosed?'休館日です。次の営業日はカレンダーでご確認ください。':`営業時間 10:00〜${esc(t.closingTime||'—')}・${esc(t.durationLabel||'利用時間は当日案内')}。`;
 return{kind:'tomorrow',html:`<div class="v38-hero-icon">${svg('calendar')}</div><div class="v38-hero-body"><h1>${esc(heading)}のご案内</h1><p>${detail}</p><p>予約・空き枠は明日の受付開始後に確認できます。</p></div>`};
}
if(saved){
const rec=reservationInfo(),kind=String(data?.kind||'');
const finished=rec&&String(data?.receipt||'')===String(rec.receiptNo)&&
  ['canceled','guided','done'].includes(kind)&&data?.source==='live'&&
  (!data?.checkedAt||Number(data.checkedAt)>=Number(rec.cachedAt||0));
if(finished)return{kind:'rebook',html:`<div class="v38-hero-icon">${svg('ticket')}</div><div class="v38-hero-body"><h1>前の受付は終了しています</h1><p>次の受付が必要な方はHOMEの受付枠をご確認ください。</p></div>`};
return{kind:'call-link',html:`<div class="v38-hero-icon">${svg('ticket')}</div><div class="v38-hero-body"><h1>受付番号は保存済みです</h1><p>現在の受付・呼出状況は画面下の「呼出」から確認できます。</p></div>`};
}
if(a.type==='web-public')return{kind:'web-public',html:`<div class="v38-hero-icon">${svg('ticket')}</div><div class="v38-hero-body"><h1>${esc(a.title)}</h1><p>${esc(a.message)}</p></div>`};
if(a.type==='open')return{kind:'open',html:`<div class="v38-hero-icon">${svg('ticket')}</div><div class="v38-hero-body"><h1>${RECEPTION_FALLBACK_ACTIVE?'当日WEB受付':'当日受付'}</h1><p>${RECEPTION_FALLBACK_ACTIVE?'現在は従来のWEB受付をご利用ください。':'利用する回と人数を選びます。'}</p>${RECEPTION_FALLBACK_ACTIVE?(hasVerifiedWebReceptionSlot()?action('reception','WEB受付を開く','primary'):''):action('reception','順番を取る','primary')}</div>`};
return{kind:a.type,html:`<div class="v38-hero-icon">${svg(a.type==='error'?'alert':'clock')}</div><div class="v38-hero-body"><h1>${esc(a.title)}</h1><p>${esc(a.message)}</p></div>`};
}
const kind=String(data.kind||'sync'),receipt=String(data.receipt||'').trim();if(kind==='pending'&&receipt)return{kind:'pending',html:`<div class="v38-hero-icon">${svg('ticket')}</div><div class="v38-hero-body"><div class="v38-pending-eyebrow">保存済みの受付番号</div><div class="v38-pending-number">${esc(receipt)}</div><p class="v38-pending-status">呼出の最新情報は、画面下の「呼出」で確認できます。</p></div>`};if(kind==='error')return{kind:'error',html:`<div class="v38-hero-icon">${svg('alert')}</div><div class="v38-hero-body"><h1>受付状況を取得できません</h1><p>呼出状況からもう一度お試しください。</p>${receipt?reservationCard(receipt):''}${action('callstatus','呼出状況を見る')}</div>`};if(kind==='waiting'){const n=Number.isSafeInteger(data.ahead)&&data.ahead>=0?data.ahead:null;if(n===null)return{kind:'waiting steady',html:`<div class="v38-hero-icon">${svg('queue')}</div><div class="v38-hero-body">${stateLabel('呼出前')}<h1>順番をお待ちください</h1><p>WEB受付とLINE受付の待ち順を確認しています。</p>${reservationCard(receipt)}${action('callstatus','詳しく見る')}</div>`};const proximity=n<=3?'ready':n<=5?'near':n<=10?'closer':n>=20?'far':'steady';return{kind:`waiting ${proximity}`,html:`<div class="v38-hero-icon">${svg('queue')}</div><div class="v38-hero-body">${stateLabel('呼出前')}<h1>順番をお待ちください</h1><div class="v38-ahead"><small>あと</small><strong>${n}</strong><span>組</span></div><div class="v38-eta">${eta(n)}</div>${reservationCard(receipt)}${action('callstatus','詳しく見る')}</div>`}}if(kind==='calling')return{kind:'calling',html:`<div class="v38-hero-icon">${svg('bell')}</div><div class="v38-hero-body">${stateLabel('呼出中')}<h1>ご入場可能です</h1><p>受付番号をご準備のうえ、ASOBooN入口へお越しください。</p><div class="v38-deadline">呼出から30分以内</div>${reservationCard(receipt)}${action('callstatus','入口案内を見る','calling')}</div>`};if(kind==='hold')return{kind:'hold',html:`<div class="v38-hero-icon">${svg('alert')}</div><div class="v38-hero-body">${stateLabel('保留')}<h1>受付でご確認ください</h1><p>受付番号をご準備のうえ、ASOBooN入口でご確認ください。</p>${reservationCard(receipt)}${action('callstatus','呼出状況を見る')}</div>`};if(kind==='guided'||kind==='guide')return{kind:'guided',html:`<div class="v38-hero-icon">${svg('check')}</div><div class="v38-hero-body">${stateLabel('案内済み')}<h1>ご入場済みです</h1><p>ASOBooNをお楽しみください。</p>${reservationCard(receipt)}${availability().type==='open'?action('reception',RECEPTION_FALLBACK_ACTIVE?'WEB受付を開く':'次の回を受付する','primary'):''}<div class="v38-inline-actions">${action('timeguide','アソブーンタイマー')}${action('entry','一時退場・再入場')}</div></div>`};if(kind==='canceled'||(kind==='none'&&data.canceled)){const a=availability();return{kind:'canceled',html:`<div class="v38-hero-icon">${svg('alert')}</div><div class="v38-hero-body">${stateLabel('取り消し')}<h1>受付が取り消されました</h1><p>この受付はキャンセルされています。</p>${reservationCard(receipt)}${a.type==='open'&&RECEPTION_FALLBACK_ACTIVE?action('reception','WEB受付を開く','primary'):''}</div>`}}if(kind==='closed')return{kind:'closed',html:`<div class="v38-hero-icon">${svg('check')}</div><div class="v38-hero-body">${stateLabel('受付終了')}<h1>本日の受付は終了しました</h1><p>この受付番号の呼出状況表示は終了しています。</p>${reservationCard(receipt)}</div>`};if(kind==='none'){const a=availability();if(a.type==='open')return{kind:'open',html:`<div class="v38-hero-icon">${svg('ticket')}</div><div class="v38-hero-body"><h1>${RECEPTION_FALLBACK_ACTIVE?'当日WEB受付':'当日受付'}</h1><p>${RECEPTION_FALLBACK_ACTIVE?'現在は従来のWEB受付をご利用ください。':'利用する回と人数を選びます。'}</p>${RECEPTION_FALLBACK_ACTIVE?(hasVerifiedWebReceptionSlot()?action('reception','WEB受付を開く','primary'):''):action('reception','順番を取る','primary')}</div>`};return{kind:a.type,html:`<div class="v38-hero-icon">${svg(a.type==='error'?'alert':'clock')}</div><div class="v38-hero-body"><h1>${esc(a.title)}</h1><p>${esc(a.message)}</p>${a.type==='error'?action('reception','受付画面を開く','primary'):action('first','利用案内へ')}</div>`}}return{kind:'sync',html:`<div class="v38-hero-icon">${svg('clock')}</div><div class="v38-hero-body"><h1>${T.loading}</h1><p>${esc(data.message||'少しお待ちください。')}</p>${receipt?action('callstatus','詳しく見る'):''}</div>`}}
function renderHero(data={}){const el=root.querySelector('#v38Hero');if(!el)return;const v=heroMarkup(data),sig=v.kind+'|'+v.html;if(sig===lastHero&&el.dataset.rendered==='1')return;lastHero=sig;el.dataset.rendered='1';el.className=`v38-hero ${v.kind}`;el.innerHTML=v.html;document.body.classList.remove('v38-state-waiting','v38-state-calling','v38-state-guided','v38-state-hold','v38-state-canceled','v38-state-closed');const theme=String(v.kind).split(/\s+/)[0];if(['waiting','calling','guided','hold','canceled','closed'].includes(theme))document.body.classList.add(`v38-state-${theme}`);}
window.ASOBOON_V38_REFRESH_AVAILABILITY=()=>renderHero(latest||{kind:'none'});
function patchToday(){const b=root.querySelector('#v38Today');if(!b)return;const v=b.querySelectorAll('strong'),compact=window.ASOBOON_MINT_V51_PREVIEW===true,today=businessForBoard(),c=!!today?.isClosed;
if(closingPreview()){
 const t=tomorrowRule();b.setAttribute('aria-label','明日の営業と利用時間');
 const captions=b.querySelectorAll('small');
 setText(captions[1],'営業区分・営業時間');setText(captions[2],'利用時間');
 setText(v[0],'明日の営業');
 setText(v[1],!t?'確認中':t.isClosed?'休館日':String(t.businessType||'').replace('土日祝日','土日祝')+' 10:00〜'+String(t.closingTime||'—'));
 setText(v[2],t&&!t.isClosed?String(t.durationLabel||'').replace(/制$/u,''):'');
 b.classList.toggle('closed',t?.isClosed===true);return;
}
b.setAttribute('aria-label','本日の営業と利用時間');
 const captions=b.querySelectorAll('small');
 setText(captions[1],'利用時間');setText(captions[2],'閉館');
 if(today){const k=today.businessType||'—',d=today.durationLabel||'—',t=today.closingTime||'—';setText(v[0],compact?'今日の営業':c?'休館':k);setText(v[1],compact?(c?'休館日':k.replace('土日祝日','土日祝')+(/^\d{2}:\d{2}$/.test(t)?' 10:00〜'+t:'')):c?'—':d);setText(v[2],compact?(c?'':d==='—'?'':/(?:無制限|制限なし|制)$/u.test(d)?d:d+'制'):c?'—':t);b.classList.toggle('closed',c);return}const unavailable=Boolean(dayError||day?.ok||displayDay?.ok);setText(v[0],compact?'今日の営業':unavailable?'取得できません':T.loading);setText(v[1],compact?(unavailable?'取得不可':T.loading):'—');setText(v[2],compact?'':'—')}
function readTimeguideResult(){try{return JSON.parse(localStorage.getItem(TIMEGUIDE_KEY)||'null')}catch{return null}}
function patchTimeguideShortcut(){
const card=root.querySelector('#v38TimeguideShortcut');if(!card)return;
const eyebrow=card.querySelector('[data-timeguide-eyebrow]'),title=card.querySelector('[data-timeguide-title]'),summary=card.querySelector('[data-timeguide-summary]');
const saved=readTimeguideResult(),valid=saved&&day&&!day.isClosed&&String(saved.businessDate||'')===String(day.operationalDate||'')&&/^\d{2}:\d{2}$/.test(String(saved.endTime||''));
if(!valid){setText(eyebrow,'利用中にも便利');setText(title,'アソブーンタイマー');setText(summary,'遊べる時間の目安を表示');card.classList.remove('has-timeguide-result');return}
const entry=String(saved.entryTime||''),end=String(saved.endTime||''),duration=String(saved.durationLabel||'');
let detail=entry?entry+'入場':'入力済み';
if(saved.unlimited)detail+=(detail?'・':'')+'時間制限なし';
else if(saved.limitedByClose)detail+=(detail?'・':'')+'閉館時刻まで';
else if(duration)detail+=(detail?'・':'')+duration;
setText(eyebrow,'アソブーンタイマー');setText(title,end+'まで遊べる');setText(summary,detail);card.classList.add('has-timeguide-result');
}
function readCrowdCache(){try{const x=JSON.parse(localStorage.getItem(CROWD_CACHE_KEY)||'null');if(!x||!Array.isArray(x.slots)||!x.slots.length||Date.now()-Number(x.savedAt||0)>CROWD_CACHE_MAX_AGE_MS)return null;if(day&&String(x.operationalDate||'')!==String(day.operationalDate||''))return null;return x}catch{return null}}
function restoreFreshCrowdForDay(){
if(crowdSlots)return false;
const cached=readCrowdCache();
if(!cached||cached.verifiedFresh!==true||Date.now()-Number(cached.savedAt||0)>CROWD_STALE_MS)return false;
const flags=new Map(Array.isArray(cached.publicFlags)?cached.publicFlags:[]);
const needed=[...(CROWD_SETTINGS.IDS[cached.businessType]||[]),...(R.slotsFor(cached.businessType,'onsite')||[]).map(x=>String(x.waitTypeId||''))];
if(!needed.length||!needed.every(id=>typeof flags.get(id)==='boolean'))return false;
crowdPublicFlags=flags;crowdFlagsDate=String(cached.operationalDate||'');
crowdSlots=cached.slots;
crowdDetails=Array.isArray(cached.details)?cached.details:[];
crowdAt=Number(cached.savedAt);
crowdStale=false;
renderSlots();
return true;
}
function publishedFlagsForDay(type=day?.businessType){
 const slots=R.slotsFor(String(type||''),'onsite')||[];
 const ids=[...(CROWD_SETTINGS.IDS[String(type||'')]||[]),...slots.map(x=>String(x.waitTypeId||''))];
 if(!ids.length||!crowdPublicFlags||!ids.every(id=>crowdPublicFlags.has(id)))return null;
 return [...crowdPublicFlags];
}
function writeCrowdCache(slots,details,stale=false){try{
 const flags=publishedFlagsForDay();
 localStorage.setItem(CROWD_CACHE_KEY,JSON.stringify({slots,details,operationalDate:String(day?.operationalDate||''),businessType:String(day?.businessType||''),savedAt:crowdAt>0?crowdAt:Date.now(),publicFlags:flags,verifiedFresh:stale!==true&&crowdAt>0&&!!flags}));dispatchEvent(new Event('ac'));
}catch{}}
function readLastCrowd(){
for(const key of [LAST_CROWD_KEY,CROWD_CACHE_KEY])try{
const x=JSON.parse(localStorage.getItem(key)||'null'),age=Date.now()-Number(x?.savedAt||0);
if(!x||(x.date||x.operationalDate)!==nowJst().date||!CROWD_SETTINGS.IDS[x.businessType]||!Array.isArray(x.slots)||!Array.isArray(x.details)||age<0||age>86400000)continue;
const required=[...CROWD_SETTINGS.IDS[x.businessType],...(R.slotsFor(x.businessType,'onsite')||[]).map(y=>String(y.waitTypeId||''))];
const flags=new Map(Array.isArray(x.publicFlags)?x.publicFlags:[]);
if(!required.every(id=>typeof flags.get(id)==='boolean'))continue;
if(key===CROWD_CACHE_KEY){
if(x.verifiedFresh!==true)continue;
try{localStorage.setItem(LAST_CROWD_KEY,JSON.stringify({date:x.operationalDate,businessType:x.businessType,slots:x.slots,details:x.details,savedAt:x.savedAt,publicFlags:x.publicFlags}))}catch{}
}
return x;
}catch{}
return null;
}
function saveLastCrowd(){
const flags=publishedFlagsForDay();
if(day?.operationalDate!==nowJst().date||day?.isClosed||crowdAt<=0||crowdStale||!flags)return;
try{localStorage.setItem(LAST_CROWD_KEY,JSON.stringify({date:day.operationalDate,businessType:day.businessType,slots:crowdSlots,details:crowdDetails,savedAt:crowdAt,publicFlags:flags}))}catch{}
}
function businessForBoard(){
const today=nowJst().date;
return window.ASOBOON_CURRENT_BUSINESS_DAY=displayDay?.operationalDate===today?displayDay:day?.operationalDate===today?day:null;
}
function crowdReadOnly(){
const business=businessForBoard(),now=nowJst(),closing=clockMinutes(business?.closingTime);
return !day||!!dayError||(crowdClosed&&publicReception?.verified!==true)||day?.operationalDate!==now.date
||availability().type==='ended'||(Number.isFinite(closing)&&now.minutes>=closing);
}
function safePeople(value){
if(typeof value!=='number'&&!(typeof value==='string'&&/^\d+$/.test(value)))return null;
const n=Number(value);
return Number.isSafeInteger(n)&&n>=0&&n<=CROWD_SETTINGS.CAPACITY?n:null;
}
function normCrowdName(value){return String(value||'').normalize('NFKC').replace(/\s+/g,'').trim()}
function onsiteRemaining(webId,rows=crowdDetails,type=day?.businessType){
const label=ONSITE_CROWD_NAMES[String(type||'')]?.[String(webId||'')];
if(!label||!Array.isArray(rows))return null;
const matched=rows.filter(row=>normCrowdName(row?.detailedWaitType)===normCrowdName(label));
if(matched.length!==1||matched[0]?.reserveUnit!=='PERSON')return null;
const n=safePeople(matched[0].remaining);
return n===0&&matched[0].remainingVerified!==true?null:n;
}
function verifiedWebRemaining(slot){
if(!slot||slot.reserveUnit!=='PERSON'||slot.evidence!=='PERSON'||slot.matchMode!=='exact-name')return null;
return safePeople(slot.remaining);
}
function validCrowdSlots(){
const age=Date.now()-crowdAt,ended=crowdReadOnly();
const archive=ended&&!crowdHiddenConfirmed?readLastCrowd():null;
const live=day?.operationalDate===nowJst().date&&!crowdHiddenConfirmed&&!crowdClosed&&!crowdStale&&crowdAt>0&&age>=0&&age<=CROWD_STALE_MS
&&Array.isArray(crowdSlots)&&crowdSlots.length
?{businessType:day?.businessType,operationalDate:day?.operationalDate,
slots:crowdSlots,details:crowdDetails,savedAt:crowdAt}:null;
const trusted=archive||live;
const type=String(trusted?.businessType||businessForBoard()?.businessType||'');
const ids=O.web?.(businessForBoard(),nowJst().date)?CROWD_SETTINGS.IDS[type]||[]:[];
const sourceDate=String(trusted?.date||trusted?.operationalDate||'');
return ids.map(id=>{
const matches=(trusted?.slots||[]).filter(x=>String(x?.waitTypeId||'')===id);
const slot=matches.length===1?matches[0]:null;
const onsiteId=R.slotsFor(type,'onsite')[ids.indexOf(id)]?.waitTypeId;
const flags=archive?new Map(archive.publicFlags):crowdPublicFlags;
const known=flags instanceof Map;
const webRetired=known&&flags.get(id)!==true;
const onsiteRetired=known&&flags.get(onsiteId)!==true;
if(!ended&&webRetired&&onsiteRetired)return null;
const webHidden=flags?.get(id)!==true||crowdPublicFlags?.get(id)===false,onsiteHidden=flags?.get(onsiteId)!==true||crowdPublicFlags?.get(onsiteId)===false;
return {id,webHidden,onsiteHidden,webRetired,onsiteRetired,time:String(slot?.slotKey||'')||({'0024':'10:00','0027':'14:00','0036':'10:00','0038':'13:30','0030':'10:00','0032':'12:30','0034':'15:00'})[id],
web:webHidden?null:verifiedWebRemaining(slot),onsite:onsiteHidden?null:trusted?onsiteRemaining(id,trusted.details,type):null,
verifiedAt:trusted?.savedAt||0,sourceDate};
 }).filter(Boolean);
}
function hasVerifiedWebReceptionSlot(){
 const date=nowJst();
 if(date.minutes<420||!airwaitWebReceptionUrl()||!businessForBoard()||businessForBoard().isClosed||
    crowdHiddenConfirmed||crowdStale||crowdAt<=0||
    Date.now()-crowdAt>CROWD_STALE_MS||crowdReadOnly())return false;
 return validCrowdSlots().some(slot=>!slot.webHidden&&slot.sourceDate===date.date&&
   slot.verifiedAt>0&&Number.isSafeInteger(slot.web)&&slot.web>0);
}
function remainingMarkup(label,value,channel,{time='',webUrl='',readonly=false}={}){
if(readonly){
const number=value===null?'<small class="v38-crowd-unknown">確認中</small>':String(value)+'<small>人</small>';
return '<div class="v38-crowd-channel v38-crowd-channel--'+channel+' is-readonly" aria-label="'+esc(label+'、受付終了')+'"><span>'+esc(label)+'</span><strong data-v613-n="'+(value===null?'':value)+'">'+number+'</strong></div>';
}

const people=value===null?'確認中':value+'人';
const content=`<span>${esc(label)}</span><strong data-v613-n="${value??''}">${value===null?'<small class="v38-crowd-unknown">確認中</small>':`<span class="v38-crowd-remain-label">残り</span>${value}<small>人</small>`}</strong>`;
const className=`v38-crowd-channel v38-crowd-channel--${channel}`;
const destination=channel==='web'?(value===0?'WEB受付は満員です':value===null?'WEB受付枠の空きを確認できません':webUrl?'AirウェイトのWEB受付へ':'WEB受付ページを確認できません'):'LINEミニアプリの受付へ';
const accessible=`${time}。${label}の残り${people}。${destination}`;
if(channel==='web'){
if(!webUrl||value===null||value<=0){const reason=value===0?'WEB受付は満員です':!webUrl?'WEB受付ページを確認できません':'WEB受付枠の空きを確認できません';return `<div class="${className} is-unavailable" aria-label="${esc(accessible)}">${content}<span class="v38-crowd-tap">${reason}</span></div>`;}
return `<a class="${className}" href="${esc(webUrl)}" target="_blank" rel="noopener noreferrer" data-external="1" aria-label="${esc(accessible)}">${content}<span class="v38-crowd-tap">WEBで受付する ↗</span></a>`;
}
return `<button class="${className}" type="button" data-v7-view="reception" data-v7-slot="${esc(time)}" aria-label="${esc(accessible)}">${content}<span class="v38-crowd-tap">LINEで受付する →</span></button>`;
}
let lastCrowdRenderBox=null,lastCrowdMarkup='';
function writeCrowdMarkup(box,markup){
 if(box===lastCrowdRenderBox&&markup===lastCrowdMarkup)return;
 box.innerHTML=markup;
 lastCrowdRenderBox=box;lastCrowdMarkup=markup;
}

function renderPublicReception(box){
 if(businessForBoard()?.isClosed){
  window.ASOBOON_PUBLIC_RECEPTION_STATUS=undefined;
  writeCrowdMarkup(box,'<h3>受付の空き状況</h3><p class="v38-slots-note">本日は休館日です。受付はありません。</p>');
  return true;
 }
 if(publicReception?.source==='initial'&&!dayError){
  const url=airwaitWebReceptionUrl();
  const link=url?'<a class="v38-airwait-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" data-external="1">AirウェイトでWEB受付 ↗</a>':'';
  writeCrowdMarkup(box,'<h3>受付の空き状況</h3><p class="v38-slots-note" role="status">LINE・WEBの残り人数を確認しています…</p>'+(link?'<p>'+link+'</p>':''));
  return true;
 }
 if(publicReception===undefined){
  window.ASOBOON_PUBLIC_RECEPTION_STATUS=undefined;
  return false;
 }
 if(publicReception?.verified===false&&crowdReadOnly())return false;
 window.ASOBOON_PUBLIC_RECEPTION_STATUS=publicReception;
 box.classList.remove('v613-board-ready');
 box.querySelector('#v613Board')?.remove();
 const data=publicReception;
 const url=airwaitWebReceptionUrl();
 const link=url?'<a class="v38-airwait-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" data-external="1">Airウェイトで最新の受付枠を確認 ↗</a>':'';
 const header='<h3>受付の空き状況</h3>';
 const at=Date.parse(String(data?.fetchedAt||''));
 if(data?.verified!==true||!Number.isFinite(at)||Date.now()-at>90000||at>Date.now()+5000){
  writeCrowdMarkup(box,header+'<p class="v38-slots-note" role="status">最新の受付枠を確認できませんでした。未確認です。自動で再確認中です。</p><button class="v38-airwait-link" type="button" id="v615RetrySlots">もう一度確認する ↻</button><p>'+link+'</p>');
  return true;
 }
 const time=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(at));
 const p=O,profile=p?.resolve(businessForBoard(),nowJst().date);
 const rows=(Array.isArray(data.slots)?data.slots:[]).filter(x=>
  p?.expectedChannel(profile,String(x.waitTypeId))?.usage===x.usageDispType);
 if(!rows.length||(data.isOpen!==true&&data.acceptingOnline!==true)){
  writeCrowdMarkup(box,header+'<p class="v38-slots-note">Airウェイトで現在選択できる受付枠はありません。</p><div class="v38-crowd-list"></div><small>最終更新 '+esc(time)+'</small>');
  return true;
 }
 const ordered=[...rows].filter(x=>['KeyONLINE_RECEPTION_ONLY','KeySTORE_RECEPTION_ONLY'].includes(x?.usageDispType))
  .sort((a,b)=>(a.usageDispType==='KeyONLINE_RECEPTION_ONLY'?0:1)-(b.usageDispType==='KeyONLINE_RECEPTION_ONLY'?0:1));
 const currentRules=R.slotsFor(String(businessForBoard()?.businessType||''),'onsite')||[];
 const markup=ordered.map(slot=>{
  const name=String(slot.waitTypeName||'');
  const m=name.match(/(\d{1,2})時(?:(半)|([0-5]?\d)分)?/);
  const label=m?String(Number(m[1])).padStart(2,'0')+':'+String(m[2]?30:Number(m[3]||0)).padStart(2,'0'):name;
  const isWeb=slot.usageDispType==='KeyONLINE_RECEPTION_ONLY';
  const channel=isWeb?'WEB受付':'LINE・現地受付';
  const n=slot.remainingVerified===true&&Number.isSafeInteger(slot.remaining)&&slot.remaining>=0&&slot.remaining<=350?slot.remaining:null;
  const num=n===null?'確認中':n+'人';
  const canWeb=isWeb&&!crowdReadOnly()&&nowJst().minutes>=420&&data.acceptingOnline===true&&n!==null&&n>0&&url;
  const canLine=!isWeb&&data.isOpen===true&&nowJst().minutes>=lineReceptionOpenMinutes()&&n!==null&&n>0&&!crowdReadOnly()&&currentRules.some(x=>String(x.waitTypeId)===String(slot.waitTypeId));
  const action=canWeb?'<a class="v38-airwait-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" data-external="1">WEBで受付する ↗</a>':
   canLine?'<button class="v38-airwait-link" type="button" data-v7-view="reception">LINEで受付を確認 →</button>':
   '<small class="v38-crowd-unknown">'+(n===0?'この枠は満員です':'対象日・受付方法を確認してください')+'</small>';
  return '<div class="v38-crowd-card" role="group" aria-label="'+esc(label+' '+channel+' 残り'+num)+'">'
    +'<div class="v38-crowd-head"><time>'+esc(label)+'　'+esc(channel)+'</time></div>'
    +'<div class="v38-crowd-remaining"><div class="v38-crowd-channel '+(isWeb?'v38-crowd-channel--web':'v38-crowd-channel--onsite')+'"><span>'+esc(channel)+'</span><strong>'+esc(num)+'</strong></div></div>'
    +'<p class="v38-crowd-tap-hint">'+action+'</p></div>';
 }).join('');
 writeCrowdMarkup(box,header
  +'<div class="v38-crowd-refresh" role="status">最終更新 '+esc(time)+'</div>'
  +'<div class="v38-crowd-list">'+markup+'</div><p>'+link+'</p>');
 return true;
}

/* Tomorrow is a calendar plan only, never an AirWAIT availability claim. */
const TOMORROW_COPY={
 ja:['WEB受付','LINE・現地受付','明日7:00〜','明日9:30〜','受付開始前','予定枠です。受付可否・残人数は当日ご確認ください。','明日は休館日です。受付はありません。','明日の営業予定を確認しています。','営業日カレンダーで確認 ↗','すぐ入場','午前の回','14:00から','の回','頃'],
 en:['WEB tickets','LINE / On-site','Tomorrow 7:00','Tomorrow 9:30','Not open yet','Planned sessions. Check availability on the day.','Closed tomorrow. No reception.','Checking tomorrow’s schedule.','Business calendar ↗','Immediate entry','Morning session','From 14:00',' session',' approx.'],
 'zh-CN':['WEB取号','LINE／现场','明天7:00起','明天9:30起','尚未开始','计划场次。当天确认名额和取号状态。','明天休馆，不受理取号。','正在确认明天的营业安排。','营业日历 ↗','立即入场','上午场','14:00起','场','左右'],
 ko:['WEB 접수','LINE·현장 접수','내일 7:00부터','내일 9:30부터','접수 시작 전','예정 회차입니다. 당일 접수 가능 여부를 확인하세요.','내일 휴관합니다. 접수 없음.','내일 운영 일정을 확인 중입니다.','영업일 달력 ↗','즉시 입장','오전 회차','14:00부터',' 회차','경'],
 vi:['Vé WEB','LINE / Tại chỗ','Ngày mai 7:00','Ngày mai 9:30','Chưa mở','Lượt dự kiến. Kiểm tra chỗ trống trong ngày.','Ngày mai đóng cửa.','Đang kiểm tra lịch ngày mai.','Lịch hoạt động ↗','Vào ngay','Lượt buổi sáng','Từ 14:00','',' khoảng'],
 ne:['WEB दर्ता','LINE / स्थलमै','भोलि 7:00','भोलि 9:30','दर्ता सुरु भएको छैन','योजना मात्र। उपलब्धता सोही दिन हेर्नुहोस्।','भोलि बन्द। दर्ता छैन।','भोलिको तालिका जाँच हुँदैछ।','कार्यदिन पात्रो ↗','तुरुन्त प्रवेश','बिहानको पालो','14:00 देखि',' को पालो',' करिब'],
 kmr:['Tomarkirina WEB','LINE / li cihê','Sibê 7:00','Sibê 9:30','Hê dest pê nekiriye','Demên plankirî. Di rojê de berdestbûnê kontrol bikin.','Sibê girtî ye. Tomarkirin tune.','Bernameya sibê tê kontrolkirin.','Salnameya kar ↗','Ketina yekser','Dora sibehê','Ji 14:00','', ' nêzîkê']
};
function tomorrowPlanMarkup(day){
 const lang=String(window.ASOBOON_I18N?.language||document.documentElement.lang||'ja');
 const t=TOMORROW_COPY[lang]||TOMORROW_COPY[lang.startsWith('zh')?'zh-CN':'ja'];
 const profile=O.resolve?.(day,tomorrowISO());
 const calendar='<p><a class="v38-airwait-link" href="'+esc(assetHref('business-calendar.html'))+'" data-external="1">'+esc(t[8])+'</a></p>';
 const wrap=html=>'<section id="v617TomorrowPlan" class="v617-tomorrow-plan" data-plan-profile="'+esc(profile?.key||'unknown')+'">'+html+'</section>';
 if(!profile)return wrap('<p class="v38-slots-note" role="status">'+esc(t[7])+'</p>'+calendar);
 if(profile.key==='CLOSED')return wrap('<p class="v38-slots-note">'+esc(t[6])+'</p>'+calendar);
 const web=profile.rounds.some(r=>r.web);
 const panel=(kind,label,hours)=>'<div class="v616-booking-panel" data-channel="'+kind+'"><div class="v616-booking-head"><strong class="v616-booking-title">'+esc(label)+'</strong><small class="v616-booking-hours">'+esc(hours)+'</small></div></div>';
 const channels='<section id="v616BookingChannels" class="v616-booking-channels">'+(web?panel('web',t[0],t[2]):'')+panel('line',t[1],t[3])+'</section>';
 const entry=value=>String(value||'').replace('すぐ入場',t[9]).replace('14:00から',t[11]).replace('頃',t[13]);
 const title=value=>String(value||'').replace('すぐ入場',t[9]).replace('午前の回',t[10]).replace('14:00から',t[11]).replace('の回',t[12]);
 const rows=profile.rounds.map(r=>'<div class="v617-plan-row"><strong class="v617-plan-title">'+esc(title(r.title))+'</strong><div class="v617-plan-times">'+
  (web?'<span data-channel="web">'+esc(r.web?entry(r.web.entry):'—')+'</span>':'')+
  '<span data-channel="line">'+esc(r.line?entry(r.line.entry):'—')+'</span></div><small class="v617-plan-state">'+esc(t[4])+'</small></div>').join('');
 return wrap(channels+'<div class="v617-plan-rows" data-dual="'+(web?'true':'false')+'">'+rows+'</div><p class="v617-plan-note">'+esc(t[5])+'</p>');
}
function renderSlots(){
 const box=root.querySelector('#v38Slots');if(!box)return;
 if(closingPreview()){
  const name=tomorrowHeading();
  writeCrowdMarkup(box,'<h3>'+esc(name)+'の受付予定</h3>'+tomorrowPlanMarkup(tomorrowRule()));
  return;
 }

 if(renderPublicReception(box))return;
 const business=businessForBoard();
 const webOpen=hasVerifiedWebReceptionSlot();
 const times='<div class="v38-opening-hours" aria-label="受付開始時刻">'+(webOpen?'<span>WEB受付 <strong>7:00〜</strong><small>対象日のみ</small></span>':'')+'<span>LINE受付 <strong>'+esc(lineReceptionOpenDisplay())+'〜</strong></span></div>';
 if(!business){writeCrowdMarkup(box,'<h3>受付の空き状況</h3>'+times+'<p class="v38-slots-note">'+(dayError?'営業情報を取得できません。':'受付枠を確認しています…')+'</p>');return}
 if(business.isClosed){writeCrowdMarkup(box,'<h3>受付の空き状況</h3>'+times+'<p class="v38-slots-note">本日は休館日です。</p>');return}
 const slots=validCrowdSlots(),ended=crowdReadOnly();
 if(!slots.length){const message=crowdPublicFlags instanceof Map&&!ended?'現在、公開されている受付枠はありません。':'受付枠の人数を確認できません。';writeCrowdMarkup(box,'<h3>受付の空き状況</h3>'+times+'<p class="v38-slots-note">'+message+'</p>');return}
 const stamp=slots.find(x=>x.verifiedAt>0)?.verifiedAt||0;
 const time=stamp?new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(stamp)):'';
 const switched=ended&&slots.some(slot=>slot.verifiedAt>0&&slot.sourceDate&&slot.sourceDate!==nowJst().date);
 const endedNote=ended?'<p class="v38-crowd-closed-note" role="status">本日の受付枠は終了しました。'+
   (switched?'数字は'+time+'取得時点の受付切替後の値です。本日終了時の人数とは異なります。':
    time?'数字は'+time+'に確認した人数です。':'最新の人数は確認できません。')+'</p>':'';
 const webUrl=airwaitWebReceptionUrl();
 const rows=slots.map(slot=>{
  const label=slot.id==='0024'?'すぐ入場':slot.id==='0027'?'14:00から':slot.time+'回';
  const spoken=value=>value===null?'確認中':value+'人';
  return '<div class="v38-crowd-card crowd-unknown'+(ended?' is-readonly':'')+'" role="group" aria-label="'+esc(label+'。WEB受付の残り'+spoken(slot.web)+'。LINE受付の残り'+spoken(slot.onsite))+'">'
   +'<div class="v38-crowd-head"><time>'+esc(label)+'</time></div>'
   +'<div class="v38-crowd-remaining" aria-label="WEB受付とLINE受付の残り人数"><div class="v38-crowd-remaining-title">残り人数</div><div class="v38-crowd-channels">'
   +(slot.webRetired&&!ended?'<div class="v38-crowd-channel v38-crowd-channel--web is-unavailable"><span>WEB受付</span><strong>受付なし</strong></div>':remainingMarkup('WEB受付',slot.web,'web',{time:slot.time,webUrl,readonly:ended||slot.webHidden}))
   +(slot.onsiteRetired&&!ended?'<div class="v38-crowd-channel v38-crowd-channel--onsite is-unavailable"><span>LINE受付</span><strong>受付なし</strong></div>':remainingMarkup('LINE受付',slot.onsite,'onsite',{time:slot.time,readonly:ended||slot.onsiteHidden}))
   +'</div></div>'+(ended?'':'<p class="v38-crowd-tap-hint">受付方法をタップ</p>')+'</div>';
 }).join('');
 const refresh='<div class="v38-crowd-refresh" role="status"><span id="v38CrowdAge">'+esc(time?'最終更新 '+time:'最終更新 —:—')+'</span><button type="button" id="v38CrowdUpdate" '+(crowdRetryAt>Date.now()?'disabled title="通信集中のため自動再確認を待っています"':'')+'>↻ 今すぐ更新</button></div>';
 writeCrowdMarkup(box,'<h3>受付の空き状況</h3>'+times+endedNote+refresh+'<div class="v38-crowd-list">'+rows+'</div><p class="v38-crowd-note v38-crowd-disclaimer">混雑予想は予約枠の残り人数から算出した参考値で、実際の館内滞在人数とは異なります。</p>');
}
function mount(){if(currentView()!=='home'){document.body.classList.remove('v38-home-active');return}if(!root.querySelector('.v38-home')){const old=root.querySelector('.home-shell');if(!old)return;old.outerHTML=baseHome()}document.body.classList.remove('v35-home-active','v37-home-active');document.body.classList.add('v38-home-active');patchToday();patchTimeguideShortcut();renderSlots();if(!latest&&window.ASOBOON_HOME_STATUS_SNAPSHOT)latest=window.ASOBOON_HOME_STATUS_SNAPSHOT;renderHero(latest||{kind:'sync'})}
async function publicRead(){
const m=await import('./crowd-visibility.mjs?v=2').catch(()=>null);
let p;
if(m)p=await m.publishedStatus(E.backendUrl);
else{
 const c=new AbortController(),t=setTimeout(()=>c.abort(),6500);
 try{p=await fetch(E.backendUrl+'?action=waitTypes&includePublicReception=1',{signal:c.signal}).then(r=>r.json()).then(x=>x?.ok&&Array.isArray(x.waitTypes)?x:null).catch(()=>null)}
 finally{clearTimeout(t)}
}
publicReception=p?.publicReception??m?.freshPublicOnFailure(publicReception,p,day?.operationalDate,nowJst().date)??(publicReception?.source==='failed'?publicReception:p?undefined:{verified:false,source:'unverified',slots:[]});
renderSlots();renderHero(latest||{kind:'none'});return {m,publicStatus:p};
}
async function fetchCrowd(force=false,manual=false){
 if(document.hidden||currentView()!=='home'||crowdLoading)return;
 if(Date.now()<crowdRetryAt){void publicRead().catch(()=>{});scheduleCrowd();return}
 if(!force&&crowdSlots&&!crowdStale&&Date.now()-crowdAt<30000){if(publicReception?.source==='initial'){publicReception={verified:false,source:'cached-unverified',slots:[]};renderSlots()}scheduleCrowd();return}
 crowdLoading=true;crowdError='';crowdClosed=false;
 if(crowdFlagsDate!==String(day?.operationalDate||'')){crowdPublicFlags=null;crowdFlagsDate=''}
 const button=root.querySelector('#v38CrowdUpdate');if(button){button.disabled=true;button.textContent='確認中…'}
 const publicJob=publicRead().catch(()=>({m:null,publicStatus:null}));
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),8000);
 try{
  const url=new URL(E.backendUrl);url.searchParams.set('action','crowdRemaining');if(manual)url.searchParams.set('refresh','manual');
  const early=earlyCrowd;earlyCrowd=null;
  let response,data;
  if(!manual&&early?.date===day?.operationalDate&&Date.now()-early.at<90000){
   const result=await early.job;if(result.error)throw result.error;
   response=result.response;data=result.data;
  }else{response=await fetch(url,{cache:'no-store',signal:ctrl.signal});data=await response.json()}
  if(data?.warning==='AIRWAIT_CROWD_EMPTY')throw Error('AIRWAIT_CROWD_EMPTY');
  if(!response.ok||data?.ok!==true||!Array.isArray(data.slots)||!data.slots.length)
   throw Error(response.status===429?'RATE_LIMITED':String(data?.error||'CROWD_UNAVAILABLE'));
  const t=readLastCrowd()?.businessType||businessForBoard()?.businessType||day?.businessType;
  const {m,publicStatus}=await publicJob;
  const types=publicStatus?.waitTypes||null;
  const flagsVerified=Array.isArray(types);
  if(flagsVerified){crowdPublicFlags=new Map(types.filter(x=>typeof x.dispFlg==='boolean').map(x=>[String(x.waitTypeId),x.dispFlg]));crowdFlagsDate=String(day?.operationalDate||'')}
  if(m?.allHidden(types,R.slotsFor(t,'onsite'),CROWD_SETTINGS.IDS[t])===true&&
     !(publicReception?.verified===true&&publicReception.isOpen&&publicReception.slots?.length>0)){
   crowdHiddenConfirmed=true;crowdClosed=true;crowdSlots=null;crowdDetails=[];crowdAt=0;
   try{localStorage.removeItem(LAST_CROWD_KEY);localStorage.removeItem(CROWD_CACHE_KEY)}catch{}
   return;
  }
  crowdHiddenConfirmed=false;
  crowdSlots=data.slots;crowdDetails=Array.isArray(data.observedDetails)?data.observedDetails:[];
  crowdStale=data.stale===true||!flagsVerified;
  const fetchedAt=data.fetchedAt==null?Date.now():Date.parse(data.fetchedAt);
  crowdAt=fetchedAt<=Date.now()&&!crowdStale?fetchedAt:0;
  if(crowdStale)crowdRetryAt=Date.now()+60000;else crowdRetryAt=0;
  crowdError='';writeCrowdCache(crowdSlots,crowdDetails,crowdStale);saveLastCrowd();
 }catch(e){
  const reason=String(e?.message||e||'CROWD_UNAVAILABLE');
  if(!publicReception?.verified&&reason!=='AIRWAIT_CROWD_EMPTY')publicReception={verified:false,source:'failed',slots:[]};
  if(reason==='AIRWAIT_CROWD_EMPTY'){
   crowdSlots=null;crowdDetails=[];crowdAt=0;crowdStale=false;crowdClosed=true;crowdRetryAt=Date.now()+30000;
  }else{
   const cached=readCrowdCache();
   if(!crowdSlots&&cached?.slots){crowdSlots=cached.slots;crowdDetails=Array.isArray(cached.details)?cached.details:[];crowdAt=cached.verifiedFresh===true?Number(cached.savedAt||0):0;crowdStale=cached.verifiedFresh!==true}
   crowdRetryAt=Date.now()+(reason.includes('RATE_LIMITED')?90000:30000+Math.floor(Math.random()*5000));
   crowdStale=true;
   crowdError=crowdSlots?'':reason;
  }
 }finally{
  clearTimeout(timer);
  if(!crowdClosed&&(crowdError||crowdSlots?.every(s=>s?.evidence==='NO_MATCH')||!validCrowdSlots().some(s=>s.web!==null||s.onsite!==null))&&day){
   renderSlots();
   const date=day.operationalDate;
   try{
    const m=await import('./crowd-visibility.mjs?v=2');
    const type=readLastCrowd()?.businessType||businessForBoard()?.businessType||day.businessType;const closed=await m.check(E.backendUrl,R.slotsFor(type,'onsite'),CROWD_SETTINGS.IDS[type]);
    if(closed===true&&date===day?.operationalDate){
      crowdHiddenConfirmed=true;crowdClosed=true;
      crowdSlots=null;crowdDetails=[];crowdError='';crowdAt=0;
      try{localStorage.removeItem(LAST_CROWD_KEY);localStorage.removeItem(CROWD_CACHE_KEY)}catch{}
    }
   }catch{}
  }
  if(crowdClosed)try{localStorage.removeItem(CROWD_CACHE_KEY)}catch{}
  crowdLoading=false;
  if(currentView()==='home'){renderSlots();renderHero(latest||{kind:'none'});scheduleCrowd()}
 }
}
async function refreshDay(force=false){if(closingPreview())void loadTomorrow();if(dayLoading)return;if(typeof D.getCurrent!=='function'){dayError='BUSINESS_DAY_UNAVAILABLE';renderSlots();return}dayLoading=true;dayError='';if(!day&&!force)prefetchCrowd();try{const previousDate=String(day?.operationalDate||'');day=await Promise.race([D.getCurrent({force}),new Promise((_,reject)=>setTimeout(()=>reject(Error('BUSINESS_DAY_HOME_TIMEOUT')),12000))]);if(!day?.ok)throw Error('BUSINESS_DAY_UNAVAILABLE');if(previousDate&&previousDate!==String(day.operationalDate)){crowdSlots=null;crowdDetails=[];crowdAt=0;crowdStale=false;crowdClosed=false;crowdHiddenConfirmed=false;crowdPublicFlags=null;clearTimeout(crowdPollTimer)}
 displayDay=day.operationalDate===nowJst().date?day:null;
 if(!displayDay&&typeof D.getByDate==='function'){
  try{
   const today=nowJst().date;
   const resolved=await Promise.race([D.getByDate(today),new Promise((_,reject)=>setTimeout(()=>reject(Error('DISPLAY_DAY_TIMEOUT')),7000))]);
   if(resolved?.ok&&resolved.operationalDate===today)displayDay=resolved;
  }catch{}
 }
if(closingPreview())void loadTomorrow();
const currentBusiness=businessForBoard();if(currentBusiness&&!currentBusiness.isClosed&&['平日','平日特定日','土日祝日'].includes(String(currentBusiness.businessType||''))){restoreFreshCrowdForDay();void fetchCrowd(force)}else{crowdSlots=null;crowdDetails=[];crowdError='';crowdAt=0;crowdStale=false;clearTimeout(crowdPollTimer);if(readLastCrowd()||(currentBusiness&&!currentBusiness.isClosed))void fetchCrowd(true)}}catch(e){day=null;dayError=String(e?.message||e||'BUSINESS_DAY_UNAVAILABLE')}finally{dayLoading=false;if(currentView()==='home'){lastHero='';patchToday();patchTimeguideShortcut();renderSlots();renderHero(latest||{kind:'none'})}}}
let lastPreviewKey='';
setInterval(()=>{
 if(currentView()!=='home'||document.hidden)return;
 const key=closingPreview()?tomorrowISO():'today-'+nowJst().date;
 if(key===lastPreviewKey)return;
 lastPreviewKey=key;
 if(closingPreview())void loadTomorrow();else void refreshDay(false);
 mount();
},30000);
root.addEventListener('click',e=>{
 if(e.target?.closest?.('#v615RetrySlots')){
  if(crowdLoading)return;
  crowdRetryAt=0;publicReception={verified:false,source:'initial',slots:[]};
  renderSlots();renderHero(latest||{kind:'none'});
  void fetchCrowd(true,true);return;
 }
 if(e.target?.closest?.('#v38CrowdUpdate')){
  if(crowdLoading||Date.now()-crowdManualAt<15000)return;
  crowdManualAt=Date.now();
  void fetchCrowd(true,true);
 }
});
window.addEventListener('asoboon:language-changed',()=>{if(currentView()==='home'&&closingPreview())renderSlots()});window.addEventListener('asoboon:v8-home-status',e=>{latest=e.detail||{kind:'sync'};if(currentView()==='home')mount()});window.addEventListener('asoboon:v2-timeguide-updated',()=>{if(currentView()==='home')patchTimeguideShortcut()});window.addEventListener('asoboon:v2-route-rendered',()=>{lastHero='';mount();if(currentView()==='home')void refreshDay(false);else{clearTimeout(crowdPollTimer);crowdPollTimer=0}});window.addEventListener('focus',()=>{if(currentView()==='home')void refreshDay(false)});document.addEventListener('visibilitychange',()=>{if(!document.hidden&&currentView()==='home')void refreshDay(false);else{clearTimeout(crowdPollTimer);crowdPollTimer=0}});mount();if(currentView()==='home')void refreshDay(false);
})();
