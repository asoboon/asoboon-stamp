/* ASOBooN HOME v6.13 — read-only forecast/availability presentation. */
(()=>{'use strict';
const root=document.getElementById('app');if(!root)return;
const CACHE_KEY='asoboon_v2_crowd_snapshot_production_v1';
const L={
 ja:['混雑予想','入場回','WEB残り','LINE残り','※公開中のWEB・LINE枠の残人数を320人から差し引いた参考値。非公開枠は加算しません。実際の館内滞在人数とは異なります。','※残り人数が確認できない回は「—」です。'],
 en:['Crowd forecast','Entry','WEB left','LINE left','Estimate: 320 minus verified remaining in published WEB/LINE slots, divided by 320. Not live attendance.','— means remaining people could not be verified.'],
 'zh-CN':['拥挤预测','入场场次','WEB剩余','LINE剩余','参考值：(320－WEB剩余－LINE剩余)÷320，非馆内实际人数。','— 表示剩余人数未确认。'],
 ko:['혼잡 예상','입장 회차','WEB 잔여','LINE 잔여','참고치: (320 − WEB 잔여 − LINE 잔여) ÷ 320. 실제 혼잡도와 다릅니다.','—는 잔여 인원을 확인할 수 없다는 뜻입니다.'],
 vi:['Dự báo đông','Lượt vào','WEB còn','LINE còn','Tham khảo: (320 − WEB còn − LINE còn) ÷ 320; không phải số khách thực tế.','—: chưa xác nhận được số người còn.'],
 ne:['भीड अनुमान','प्रवेश समय','WEB बाँकी','LINE बाँकी','अनुमान: (320 − WEB बाँकी − LINE बाँकी) ÷ 320। वास्तविक भीड होइन।','—: बाँकी संख्या पुष्टि भएको छैन।'],
 kmr:['Pêşbîniya qelebalixiyê','Dema ketinê','WEB mayî','LINE mayî','Texmîn: (320 − WEB mayî − LINE mayî) ÷ 320. Ne hejmara rastîn a mêvanan e.','—: hejmara mayî nehat piştrastkirin.']
};
const days={
 en:['Sat/Sun/holiday','Special weekday','Weekday','Monday','2h 30m limit','3h limit','No time limit','Closed'],
 'zh-CN':['周末及节假日','特别平日','平日','周一','限时2小时30分','限时3小时','不限时','休馆'],
 ko:['주말·공휴일','특정 평일','평일','월요일','2시간 30분 제한','3시간 제한','시간 무제한','휴관'],
 vi:['Cuối tuần/ngày lễ','Ngày thường đặc biệt','Ngày thường','Thứ Hai','Giới hạn 2 giờ 30 phút','Giới hạn 3 giờ','Không giới hạn','Đóng cửa'],
 ne:['सप्ताहान्त/बिदा','विशेष कार्यदिन','कार्यदिन','सोमबार','२ घण्टा ३० मिनेट','३ घण्टा','समय सीमा छैन','बन्द'],
 kmr:['Dawiya hefteyê/cejn','Roja taybet a hefteyê','Roja hefteyê','Duşem','2 saet 30 xulek','3 saet','Bê sînor','Girtî']
};
function language(){const l=String(window.ASOBOON_I18N?.language||document.documentElement.lang||'ja');return L[l]?l:l.startsWith('zh')?'zh-CN':'ja'}
function copyTo(node,str){if(node&&node.textContent!==str)node.textContent=str}
function elem(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
function translateBusiness(){
 const target=document.querySelector('#v38Today');if(!target)return;
 const nodes=[target.querySelector('span:nth-child(2) strong'),target.querySelector('span:nth-child(3) strong')];
 const lang=language(),dict=days[lang];
 for(const [i,node] of nodes.entries()){
  if(!node)continue;
  const actual=node.textContent.trim();
  // Preserve the native Japanese value separately from this layer's translations.
  // A language switch must never promote our English/Chinese output to the source.
  const lastRendered=node.dataset.v613Rendered;
  if(!Object.prototype.hasOwnProperty.call(node.dataset,'v613Original')||actual!==lastRendered){
   node.dataset.v613Original=actual;
  }
  const jp=node.dataset.v613Original||actual;
  let display=jp;
  if(lang!=='ja'&&dict){
   if(i===0){
    if(jp==='休館日'||jp==='休館')display=dict[7]||jp;
    else{
      const names=[['平日特定日',dict[1]],['土日祝',dict[0]],['土休日',dict[0]],['平日',dict[2]],['月曜',dict[3]]];
      for(const [from,to] of names)if(display.includes(from)){display=display.replace(from,to);break}
    }
   }else{
    display=jp.includes('2時間30分')?dict[4]:jp.includes('3時間')?dict[5]:/(?:無制限|制限なし)/u.test(jp)?dict[6]:jp;
   }
  }
  copyTo(node,display);
  node.dataset.v613Rendered=display;
 }
}
function trustedBooked(card){
 // Use language-neutral values from the already verified native reception cards.
 // Never parse translated text (e.g. "残り80人" / "Left 80 people").
 function remaining(selector){
  const channel=card.querySelector(selector);
  const raw=channel?.querySelector('strong')?.getAttribute('data-v613-n');
  if(raw===null||!/^\d+$/.test(raw))return null;
  const n=Number(raw);
  return Number.isSafeInteger(n)&&n>=0&&n<=10000?n:null;
 }
 const web=remaining('.v38-crowd-channel--web');
 const line=remaining('.v38-crowd-channel--onsite');
 // Nonpublic (retired) channel has no remaining public quota; do not let
 // it prevent a verified single-channel projection.
 const retired=selector=>{
   const el=card.querySelector(selector);
   return el?.classList.contains('is-unavailable')&&
     el.querySelector('strong')?.textContent?.trim()==='受付なし';
 };
 const webRetired=retired('.v38-crowd-channel--web');
 const lineRetired=retired('.v38-crowd-channel--onsite');
 if((web===null&&!webRetired)||(line===null&&!lineRetired))return null;
 if(web===null&&line===null)return null;
 const liveWeb=web===null?0:web,liveLine=line===null?0:line;
 if(liveWeb+liveLine>320)return null;
 return Math.round((320-liveWeb-liveLine)/320*100);
}
function cloneAction(native,unknown){
 if(!native)return elem('span','v613-na','—');
 const node=native.cloneNode(true);
 node.removeAttribute('style');
 // Compact table cells are numbers, not duplicate full-sized reception buttons.
 // Keep the real link/button and its aria-label; remove redundant visual copy.
 node.querySelectorAll('.v38-crowd-tap,.v38-crowd-remain-label').forEach(e=>e.remove());
 if(node.firstElementChild?.tagName==='SPAN')node.firstElementChild.remove();
 for(const [prop,value] of Object.entries({
  'min-height':'44px','height':'44px','padding':'3px 9px 3px 3px',
  'margin':'0','border':'0','background':'transparent','box-shadow':'none',
  'border-radius':'7px','gap':'0'
 }))node.style.setProperty(prop,value,'important');
 const strongNode=node.querySelector('strong');
 if(strongNode){
  strongNode.style.setProperty('font-size','16px','important');
  strongNode.style.setProperty('line-height','1.2','important');
  // Reset the 45px legacy large-card min-height: the compact count itself
  // should shrink to its text height and sit at the centre of its 44px cell.
  strongNode.style.setProperty('min-height','0','important');
  strongNode.style.setProperty('height','auto','important');
  strongNode.style.setProperty('margin','0','important');
 }
 if(unknown){
  const strong=node.querySelector('strong');
  if(strong)strong.textContent='—';
 }
 return node;
}
const PUBLIC_GROUPS=Object.freeze([
 // Weekdays and special weekdays use different AirWAIT IDs. Never silently fall back
 // to tall legacy cards merely because a verified public slot is not a weekend ID.
 {title:'すぐ入場',web:null,line:'0023',forecast:false},
 {title:'10:00の回',web:'0024',line:null,forecast:false},
 {title:'14:00の回',web:'0027',line:'0025',forecast:false},
 {title:'10:00の回',web:'0036',line:'0035'},
 {title:'13:30の回',web:'0038',line:'0037'},
 {title:'10:00の回',web:'0030',line:'0029'},
 {title:'12:30の回',web:'0032',line:'0031'},
 {title:'15:00の回',web:'0034',line:'0033'}
]);
function publicGroupLabels(lang){
 return ({ja:['混雑予想','WEB受付','LINE・現地受付','未公開','受付枠'],en:['Crowd forecast','WEB check-in','LINE / On-site','Not published','Time'], 'zh-CN':['拥挤预测','WEB取号','LINE／现场','未公开','时段'],ko:['혼잡 예상','WEB 접수','LINE·현장','미공개','시간'],vi:['Dự báo đông','WEB','LINE / Tại chỗ','Chưa mở','Giờ'],ne:['भीड अनुमान','वेब','LINE/स्थल','खुलेको छैन','समय'],kmr:['Pêşbîniya qelebalixiyê','WEB','LINE / li cihê','Nehatiye vekirin','Dem']})[lang]||['Crowd forecast','WEB','LINE / On-site','Not published','Time'];
}
function publicCount(slot){return slot?.remainingVerified===true&&Number.isSafeInteger(slot.remaining)&&slot.remaining>=0&&slot.remaining<=350?slot.remaining:null}
function publicTime(name){const m=String(name||'').match(/(\d{1,2})時(?:(半)|([0-5]?\d)分)?/);return m?String(Number(m[1])).padStart(2,'0')+':'+String(m[2]?30:Number(m[3]||0)).padStart(2,'0'):''}
// A paired admission round still has a LINE channel before AirWAIT publishes its
// 9:30 reception slot. This is a schedule hint, NEVER an invented open slot.
function publicPendingChannel(label,{isLine=false}={}){
 const cell=publicChannel(null,null,label);
 cell.classList.add('v615-channel-pending');
 const lang=language();
 const before=({ja:'9:30から受付',en:'Opens at 9:30',
  'zh-CN':'9:30开始',ko:'9:30부터 접수',vi:'Mở lúc 9:30',
  ne:'९:३० देखि',kmr:'Ji 9:30 ve'})[lang]||'Opens at 9:30';
 const published=publicGroupLabels(lang)[3];
 const webBefore=({ja:'7:00から受付',en:'Opens at 7:00','zh-CN':'7:00开始',ko:'7:00부터 접수',
  vi:'Mở lúc 7:00',ne:'७:०० देखि',kmr:'Ji 7:00 ve'})[lang]||'Opens at 7:00';
 const status=isLine&&jstMinutes()<570?before:!isLine&&jstMinutes()<420?webBefore:published;
 cell.querySelector('.v615-channel-count').textContent=status;
 cell.setAttribute('aria-label',label+'・'+status);
 return cell;
}
function publicChannel(slot,source,label,{lineActionEnabled=false,previewEnabled=false}={}){
 const cell=elem('div','v615-channel'+(!slot?' is-unpublished':''));
 if(previewEnabled&&slot?.usageDispType==='KeySTORE_RECEPTION_ONLY'){
  cell.dataset.v7View='reception';cell.dataset.v615Nav='1';
  cell.setAttribute('role','button');cell.tabIndex=0;
  cell.setAttribute('aria-label',label+'・受付画面を開く');
 }
 cell.appendChild(elem('span','v615-channel-name',
  label+(previewEnabled&&slot?.usageDispType==='KeySTORE_RECEPTION_ONLY'?' →':'')));
 const num=publicCount(slot);
 const unit=({ja:'人',en:' people','zh-CN':'人',vi:' người',ne:' जना',ko:'명',kmr:' kes'})[language()]||'人';
 cell.appendChild(elem('strong','v615-channel-count',num===null?'—':num+unit));
 if(slot){
  const slotTime=!source&& !['0032','0031'].includes(String(slot.waitTypeId))?publicTime(slot.waitTypeName):null;
  if(slotTime)cell.appendChild(elem('small','v615-channel-time',slotTime));
  const action=source?.querySelector('.v38-crowd-tap-hint > :is(a,button,small)');
  if(action){const clone=action.cloneNode(true);clone.classList.add('v615-channel-action');
   const lang=language(),online=slot.usageDispType==='KeyONLINE_RECEPTION_ONLY';
   const translations={
    ja:['WEBで受付する ↗','LINEで受付を確認 →'],
    en:['Get a WEB ticket ↗','Check LINE tickets →'],
    'zh-CN':['网页领取号码 ↗','查看LINE取号 →'],
    vi:['Lấy số qua WEB ↗','Kiểm tra LINE →'],
    ne:['WEB टिकट लिनुहोस् ↗','LINE टिकट जाँच्नुहोस् →'],
    ko:['WEB에서 접수 ↗','LINE 접수 확인 →'],
    kmr:['Li WEBê hejmar bistîne ↗','Hejmarên LINE kontrol bike →']
   };
   // Non-actionable labels (e.g. 'この枠は満員です') must never turn into a false booking CTA.
   if(clone.matches('a[href],button:not([disabled])')){
    const text=(translations[lang]||translations.ja)[online?0:1];
    clone.textContent=text;clone.setAttribute('aria-label',text);
   }
   else if(clone.matches('small,span')){clone.textContent=window.ASOBOON_I18N?.t?.(clone.textContent.trim())||clone.textContent}
   cell.appendChild(clone)}
  else if(lineActionEnabled&&num!==null&&num>0){
   const title=({ja:'LINEで受付を確認 →',en:'Check LINE tickets →',
     'zh-CN':'查看LINE取号 →',ko:'LINE 접수 확인 →',
     vi:'Kiểm tra LINE →',ne:'LINE टिकट जाँच्नुहोस् →',
     kmr:'Hejmarên LINE kontrol bike →'})[language()]||'Check LINE tickets →';
   const button=elem('button','v615-channel-action',title);
   button.type='button';button.dataset.v7View='reception';button.setAttribute('aria-label',title);
   cell.appendChild(button);
  }
 }
 return cell;
}
// Onsite quotas come only from published AirWAIT waitTypes cross-checked with
// exact getWaitInfo PERSON details. No guess from the WEB-only public page.
function verifiedOnsiteSlots(){
 let snap;
 try{snap=JSON.parse(localStorage.getItem(CACHE_KEY)||'null')}catch{return []}
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',
  year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const age=Date.now()-Number(snap?.savedAt||0);
 if(snap?.verifiedFresh!==true||snap.operationalDate!==today||age<0||age>90000)return [];
 const flags=new Map(Array.isArray(snap.publicFlags)?snap.publicFlags:[]);
 const times={
  '0023':'すぐ入場受付【平日】','0025':'14時から【平日】',
  '0035':'10時15分から【平日特定日】','0037':'13時45分から【平日特定日】',
  '0029':'10時25分頃入場【土休日特定日】',
  '0031':'12時50分頃入場【土休日特定日】',
  '0033':'15時15分頃入場時間【土休日特定日】'
 };
 const normal=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'').trim();
 const details=Array.isArray(snap.details)?snap.details:[];
 return PUBLIC_GROUPS.flatMap(group=>{
  const id=group.line,name=times[id];
  if(!id||!name||flags.get(id)!==true)return [];
  const hits=details.filter(x=>normal(x?.detailedWaitType)===normal(name));
  if(hits.length!==1||hits[0].reserveUnit!=='PERSON')return [];
  const n=hits[0].remaining;
  return [{waitTypeId:id,waitTypeName:String(hits[0].detailedWaitType),
   usageDispType:'KeySTORE_RECEPTION_ONLY',remaining:n,
   remainingVerified:hits[0].remainingVerified===true&&Number.isSafeInteger(n)&&n>=0&&n<=350}];
 });
}
function jstMinutes(){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tokyo',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 return Number(p.hour)*60+Number(p.minute);
}
function buildPublicBoard(){
 const slots=document.getElementById('v38Slots');if(!slots)return;
 const data=window.ASOBOON_PUBLIC_RECEPTION_STATUS;
 const list=slots.querySelector(':scope > .v38-crowd-list');
 const existing=slots.querySelector('#v615SessionBoard');
 const previousAudit=slots.querySelector('#v615AirwaitAudit');
 const p=window.ASOBOON_OPERATING_PROFILES;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const profile=p?.resolve(window.ASOBOON_CURRENT_BUSINESS_DAY,today);
 if(data?.verified!==true||!list||!profile||profile.key==='CLOSED'){
  existing?.remove();previousAudit?.remove();slots.classList.remove('v615-public-ready');return
 }
 const published=[...(Array.isArray(data.slots)?data.slots:[])].filter(x=>
   ['KeyONLINE_RECEPTION_ONLY','KeySTORE_RECEPTION_ONLY'].includes(x?.usageDispType))
   .sort((a,b)=>(a.usageDispType==='KeyONLINE_RECEPTION_ONLY'?0:1)-(b.usageDispType==='KeyONLINE_RECEPTION_ONLY'?0:1));
 const onsite=verifiedOnsiteSlots().filter(x=>!published.some(p=>String(p.waitTypeId)===String(x.waitTypeId)));
 const ordered=[...published,...onsite];
 const ids=p.expectedIds(profile);
 // Extra published AirWAIT types (e.g. the infant Orange Pass) do not
 // belong to a regular admission round. Keep them visible as separate
 // verified cards; never include their remaining count in the 320-person
 // session forecast or discard all legitimate rounds because of one extra ID.
 // If no known admission round is published, preserve the native list.
 const grouped=ordered.filter(x=>ids.has(String(x.waitTypeId))&&
  x.usageDispType===p.expectedChannel(profile,String(x.waitTypeId))?.usage);
 const cards=[...list.querySelectorAll(':scope > .v38-crowd-card')];
 const eligiblePublished=published.filter(x=>ids.has(String(x.waitTypeId))&&
  x.usageDispType===p.expectedChannel(profile,String(x.waitTypeId))?.usage);
 if(cards.length!==eligiblePublished.length){existing?.remove();previousAudit?.remove();slots.classList.remove('v615-public-ready');return}
 const lang=language(),labels=publicGroupLabels(lang);
 const heroClass=document.getElementById('v38Hero')?.className||'';
 const fetched=Date.parse(String(data.fetchedAt||''));
 const previewEnabled=(data.isOpen===true||data.acceptingOnline===true)&&
  !/\b(?:ended|closed|tomorrow|error|loading)\b/.test(heroClass)&&
  jstMinutes()>=420&&Number.isFinite(fetched)&&Date.now()-fetched<=90000&&fetched<=Date.now()+5000;
 const signature=JSON.stringify([profile.key,lang,data.fetchedAt,previewEnabled,ordered.map(x=>
   [x.waitTypeId,x.remaining,x.remainingVerified,x.waitTypeName]),cards.map(x=>x.textContent),data.isOpen,jstMinutes()>=570]);
 if(existing?.dataset.signature===signature){slots.classList.add('v615-public-ready');return}
 const entries=[...eligiblePublished.map((slot,i)=>({slot,source:cards[i]})),
  ...onsite.map(slot=>({slot,source:null,synthetic:true}))];
 const map=new Map(entries.filter(x=>ids.has(String(x.slot.waitTypeId)))
  .map(x=>[String(x.slot.waitTypeId),x]));
 const board=elem('section','v615-session-board');board.id='v615SessionBoard';board.dataset.signature=signature;board.setAttribute('aria-label',labels[0]);
 const readiness=p.reconcile(profile,{slots:published,verified:true,minute:jstMinutes()});
 for(const group of profile.rounds){
  const a=map.get(group.web?.id),b=map.get(group.line?.id);
  // Missing both channels is a staff-audit item, not a customer session card.
  if(!a&&!b)continue;
  const web=publicCount(a?.slot),line=publicCount(b?.slot);
  const pct=group.forecast===false||web===null||line===null||web+line>320||
   jstMinutes()<570?null:Math.max(0,Math.min(100,Math.round((320-web-line)/320*100)));
  const card=elem('article','v615-session'+(group.forecast===false?' v615-no-forecast':''));
  const head=elem('div','v615-session-head');
  const groupTitle=group.title==='すぐ入場'?(lang==='ja'?'すぐ入場':({en:'Walk-in', 'zh-CN':'即时入场',vi:'Vào ngay',ne:'तुरुन्त प्रवेश',ko:'바로 입장',kmr:'Têketina rasterast'}[lang]||group.title)):lang==='ja'?group.title:group.title.replace('の回','');
  head.appendChild(elem('strong','v615-session-title',groupTitle));
  const forecast=elem('div','v615-session-forecast');
  forecast.appendChild(elem('span','v615-forecast-label',labels[0]));
  forecast.appendChild(elem('strong','v615-forecast-value',pct===null?'—':pct+'%'));
  head.appendChild(forecast);card.appendChild(head);
  const progress=elem('div','v615-forecast-track');progress.setAttribute('aria-hidden','true');
  const fill=elem('span','v615-forecast-fill');fill.style.width=(pct===null?0:pct)+'%';progress.appendChild(fill);card.appendChild(progress);
  const cells=elem('div','v615-channels');
  for(const [channel,metadata,item,label] of [
    ['WEB',group.web,a,labels[1]],['LINE_STORE',group.line,b,labels[2]]
  ]){
   if(!metadata)continue;
   const openingMinutes=channel==='WEB'?420:570;
   const validSlot=jstMinutes()>=openingMinutes&&item?.slot?.usageDispType===p.mode[channel]?item:null;
   const cell=validSlot?publicChannel(validSlot.slot,validSlot.source,label,{
    lineActionEnabled:channel==='LINE_STORE'&&validSlot.synthetic===true&&data.isOpen===true&&jstMinutes()>=570,
    previewEnabled:previewEnabled&&channel==='LINE_STORE'&&data.isOpen===true&&publicCount(validSlot.slot)>0&&jstMinutes()>=570
   }):publicPendingChannel(label,{isLine:channel==='LINE_STORE'});
   // Round title is the shared schedule. Individual call forecasts belong
   // only to the personal ticket screen, never to the public count board.
   cell.querySelector('.v615-channel-time')?.remove();
   const action=cell.querySelector(':scope > :is(a.v615-channel-action[href],button.v615-channel-action:not([disabled]))');
   const count=cell.querySelector(':scope > .v615-channel-count');
   if(action&&count&&publicCount(validSlot?.slot)>0){
    const label=action.getAttribute('aria-label')||action.textContent.trim();
    action.setAttribute('aria-label',[label,groupTitle,count.textContent].join(' / '));
    action.replaceChildren(count);
    action.classList.add('v618-number-action');
    cell.classList.add('v618-actionable');
   }
   cells.appendChild(cell);
  }
  if(!group.web||!group.line)cells.classList.add('v615-single-channel');
  card.appendChild(cells);board.appendChild(card);
 }
 // Supplementary AirWAIT wait types (e.g. Orange Pass) are deliberately
 // excluded from this HOME display. They never enter the 320-person forecast.
 // Keep unrelated booking and AirWAIT data untouched.
 // Public board: no staff-only AirWAIT diagnostic or internal IDs in the customer DOM.
 existing?.remove();previousAudit?.remove();slots.insertBefore(board,list);
 slots.classList.add('v615-public-ready');
}
function renderRetryState(){
 const intro=document.querySelector('#v58Primary .v58-intro'),flow=document.querySelector('#v58Flow');if(!intro||!flow)return;
 const state=flow.dataset.state,prior=intro.querySelector('#v615RetryStatus');
 if(state!=='error'&&state!=='pending'){prior?.remove();return}
 const receipt=String(window.ASOBOON_HOME_STATUS_SNAPSHOT?.receipt||'').trim();
 const kind=receipt?'call':'public';
 if(prior?.dataset.kind===kind)return;
 const shell=prior||elem('div','v615-retry-state');shell.id='v615RetryStatus';shell.dataset.kind=kind;
 shell.textContent='';
 shell.appendChild(elem('span','v615-retry-label',receipt?'受付番号は保存されています。自動で再確認中です。':'最新の受付枠を自動で再確認しています。'));
 const button=elem('button','v615-retry-button','今すぐ再確認 ↻');button.type='button';button.dataset.v615Retry=kind;shell.appendChild(button);
 if(!prior)intro.appendChild(shell);
}
function buildBoard(){
 const slots=document.getElementById('v38Slots');if(!slots)return;
 if(window.ASOBOON_PUBLIC_RECEPTION_STATUS===undefined)slots.querySelector('#v615AirwaitAudit')?.remove();
 // The public AirWAIT-selectable list owns its own live display. Never
 // rebuild stale compact rows or hide the actual booking link.
 if(window.ASOBOON_PUBLIC_RECEPTION_STATUS!==undefined){
  slots.classList.remove('v613-board-ready');
  slots.querySelector('#v613Board')?.remove();
  buildPublicBoard();
  return;
 }
 const list=slots.querySelector(':scope > .v38-crowd-list');
 if(!list){slots.classList.remove('v613-board-ready');slots.querySelector('#v613Board')?.remove();return}
 const cards=[...list.querySelectorAll(':scope > .v38-crowd-card')];
 if(!cards.length)return;
 const lang=language(),labels=L[lang]||L.ja;
 const cache=(()=>{try{const x=JSON.parse(localStorage.getItem(CACHE_KEY)||'null');return Number(x?.savedAt||0)}catch{return 0}})();
 const signature=[lang,cache,cards.map(x=>x.textContent.replace(/\s+/g,' ').trim()).join('|')].join('::');
 const existing=slots.querySelector('#v613Board');
 if(existing?.dataset.signature===signature)return;
 const board=elem('section','v613-board');board.id='v613Board';board.dataset.signature=signature;
 const grid=elem('div','v613-grid');grid.setAttribute('role','table');grid.setAttribute('aria-label',labels.join(' / '));
 const header=elem('div','v613-header');header.setAttribute('role','row');
 for(const title of labels.slice(0,4)){const col=elem('span','v613-header-cell',title);col.setAttribute('role','columnheader');header.appendChild(col)}
 grid.appendChild(header);
 for(const card of cards){
  const rawTime=card.querySelector('time')?.textContent?.trim()||'—';
  const time=rawTime.match(/\d{1,2}:\d{2}/)?.[0]||rawTime;
  const pct=trustedBooked(card);
  const row=elem('div','v613-row');row.setAttribute('role','row');
  const gauge=elem('div','v613-cell v613-gauge');gauge.setAttribute('role','cell');
  gauge.appendChild(elem('strong','v613-percent',pct===null?'—':pct+'%'));
  const track=elem('span','v613-track');track.setAttribute('aria-hidden','true');
  const bar=elem('span','v613-bar'+(pct>=100?' is-busy':''));bar.style.width=(pct===null?0:Math.min(100,pct))+'%';track.appendChild(bar);gauge.appendChild(track);
  const timeCell=elem('div','v613-cell v613-time',time);timeCell.setAttribute('role','cell');
  row.append(gauge,timeCell);
  const channels=[card.querySelector('.v38-crowd-channel--web'),card.querySelector('.v38-crowd-channel--onsite')];
  for(const channel of channels){const cell=elem('div','v613-cell v613-channel');cell.setAttribute('role','cell');cell.appendChild(cloneAction(channel,!!channel?.querySelector('.v38-crowd-unknown')));row.appendChild(cell)}
  grid.appendChild(row);
 }
 board.appendChild(grid);
 const hasUnknown=cards.some(x=>trustedBooked(x)===null);
 board.appendChild(elem('p','v613-footnote',hasUnknown?labels[5]:labels[4]));
 existing?.remove();slots.insertBefore(board,list);slots.classList.add('v613-board-ready');
}

/* Always expose the two real reception channels on HOME.
   Only the independently verified AirWAIT public list may supply slot times
   or remaining counts. Unpublished rows must never become bookable. */
/* Tomorrow is a calendar plan only, never an AirWAIT availability claim. */
const TOMORROW_COPY={
 ja:['WEB受付','LINE・現地受付','7:00〜','9:30〜','受付開始前','予定枠です。受付可否・残人数は当日ご確認ください。','明日は休館日です。受付はありません。','明日の営業予定を確認しています。','営業日カレンダーで確認 ↗','すぐ入場','午前の回','14:00から','の回','頃'],
 en:['WEB tickets','LINE / On-site','Tomorrow 7:00','Tomorrow 9:30','Not open yet','Planned sessions. Check availability on the day.','Closed tomorrow. No reception.','Checking tomorrow’s schedule.','Business calendar ↗','Immediate entry','Morning session','From 14:00',' session',' approx.'],
 'zh-CN':['WEB取号','LINE／现场','明天7:00起','明天9:30起','尚未开始','计划场次。当天确认名额和取号状态。','明天休馆，不受理取号。','正在确认明天的营业安排。','营业日历 ↗','立即入场','上午场','14:00起','场','左右'],
 ko:['WEB 접수','LINE·현장 접수','내일 7:00부터','내일 9:30부터','접수 시작 전','예정 회차입니다. 당일 접수 가능 여부를 확인하세요.','내일 휴관합니다. 접수 없음.','내일 운영 일정을 확인 중입니다.','영업일 달력 ↗','즉시 입장','오전 회차','14:00부터',' 회차','경'],
 vi:['Vé WEB','LINE / Tại chỗ','Ngày mai 7:00','Ngày mai 9:30','Chưa mở','Lượt dự kiến. Kiểm tra chỗ trống trong ngày.','Ngày mai đóng cửa.','Đang kiểm tra lịch ngày mai.','Lịch hoạt động ↗','Vào ngay','Lượt buổi sáng','Từ 14:00','',' khoảng'],
 ne:['WEB दर्ता','LINE / स्थलमै','भोलि 7:00','भोलि 9:30','दर्ता सुरु भएको छैन','योजना मात्र। उपलब्धता सोही दिन हेर्नुहोस्।','भोलि बन्द। दर्ता छैन।','भोलिको तालिका जाँच हुँदैछ।','कार्यदिन पात्रो ↗','तुरुन्त प्रवेश','बिहानको पालो','14:00 देखि',' को पालो',' करिब'],
 kmr:['Tomarkirina WEB','LINE / li cihê','Sibê 7:00','Sibê 9:30','Hê dest pê nekiriye','Demên plankirî. Di rojê de berdestbûnê kontrol bikin.','Sibê girtî ye. Tomarkirin tune.','Bernameya sibê tê kontrolkirin.','Salnameya kar ↗','Ketina yekser','Dora sibehê','Ji 14:00','', ' nêzîkê']
};
function tomorrowPlanMarkup(day,date){
 const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
 const assetHref=path=>new URL(path,new URL(window.ASOBOON_V2_ENV?.assetBase||'./',location.href)).href;
 const lang=String(window.ASOBOON_I18N?.language||document.documentElement.lang||'ja');
 const t=TOMORROW_COPY[lang]||TOMORROW_COPY[lang.startsWith('zh')?'zh-CN':'ja'];
 const profile=window.ASOBOON_OPERATING_PROFILES?.resolve(day,date);
 const calendar='<p><a class="v38-airwait-link" href="'+esc(assetHref('business-calendar.html'))+'" data-external="1">'+esc(t[8])+'</a></p>';
 const wrap=html=>'<section id="v617TomorrowPlan" class="v617-tomorrow-plan" data-plan-profile="'+esc(profile?.key||'unknown')+'">'+html+'</section>';
 if(!profile)return wrap('<p class="v38-slots-note" role="status">'+esc(t[7])+'</p>'+calendar);
 if(profile.key==='CLOSED')return wrap('<p class="v38-slots-note">'+esc(t[6])+'</p>'+calendar);
 const web=profile.rounds.some(r=>r.web);
 const panel=(kind,label,hours)=>'<div class="v616-booking-panel" data-channel="'+kind+'"><div class="v616-booking-head"><strong class="v616-booking-title">'+esc(label)+'</strong><small class="v616-booking-hours">'+esc(hours)+'</small></div></div>';
 const channels='<section id="v616BookingChannels" class="v616-booking-channels">'+(web?panel('web',t[0],t[2]):'')+panel('line',t[1],t[3])+'</section>';
 const title=value=>String(value||'').replace('すぐ入場',t[9]).replace('午前の回',t[10]).replace('14:00から',t[11]).replace('の回',t[12]);
 const words=publicGroupLabels(language());
 const count=(kind,available)=>'<span class="v617-plan-count" data-channel="'+kind+'" data-planned="'+Boolean(available)+'" aria-label="'+esc((kind==='web'?t[0]:t[1])+' '+(available?'—':words[3]))+'">'+(available?'—':'')+'</span>';
 const rows=profile.rounds.map(r=>'<div class="v617-plan-row"><div class="v617-plan-round"><strong class="v617-plan-title">'+esc(title(r.title))+'</strong>'+(r.forecast?'<span class="v617-plan-forecast"><small>'+esc(words[0])+'</small><strong>—</strong></span>':'')+'</div><div class="v617-plan-counts">'+(web?count('web',r.web):'')+count('line',r.line)+'</div></div>').join('');
 const headings=L[language()]||L.ja;
 const header='<div class="v617-plan-column-head"><span>'+esc(headings[1])+'</span><div class="v617-plan-counts">'+(web?'<span>'+esc(headings[2])+'</span>':'')+'<span>'+esc(headings[3])+'</span></div></div>';
 return wrap(channels+'<div class="v617-plan-rows" data-dual="'+web+'">'+header+rows+'</div><p class="v617-plan-note">'+esc(t[5])+'</p>');
}
function renderTomorrowPlan(host){
 const data=window.ASOBOON_TOMORROW_PLAN,placeholder=host.querySelector('#v617TomorrowPlan');
 if(!data||!placeholder)return;
 const profile=window.ASOBOON_OPERATING_PROFILES?.resolve(data.day,data.date);
 const signature=JSON.stringify([data.date,profile?.key||'unknown',language()]);
 if(placeholder.dataset.signature===signature)return;
 placeholder.outerHTML=tomorrowPlanMarkup(data.day,data.date);
 const plan=host.querySelector('#v617TomorrowPlan');if(plan)plan.dataset.signature=signature;
}
function renderBookingChannels(){
 const host=document.getElementById('v38Slots');if(!host)return;
 // Reception hours only. The verified session cards below already provide
 // remaining counts and the original booking actions. Do not duplicate them.
 // Preserve the independently validated availability flag used by the HOME hero.
 const publicData=window.ASOBOON_PUBLIC_RECEPTION_STATUS;
 const at=Date.parse(String(publicData?.fetchedAt||''));
 const previewTomorrow=document.getElementById('v38Hero')?.classList.contains('tomorrow')===true;
 const fresh=!previewTomorrow&&publicData?.verified===true&&Number.isFinite(at)&&
  at<=Date.now()+5000&&Date.now()-at<=90000;
 const p=window.ASOBOON_OPERATING_PROFILES;
 const profile=p?.resolve(window.ASOBOON_CURRENT_BUSINESS_DAY,
  new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));
 const allowed=p?.expectedIds(profile)||new Set();
 const onsite=fresh?verifiedOnsiteSlots():[];
 const lineAvailable=fresh&&publicData.isOpen===true&&jstMinutes()>=570&&
  onsite.some(x=>allowed.has(String(x.waitTypeId))&&x.remainingVerified===true&&x.remaining>0);
 if(window.ASOBOON_VERIFIED_ONSITE_AVAILABLE!==lineAvailable){
  window.ASOBOON_VERIFIED_ONSITE_AVAILABLE=lineAvailable;
  window.ASOBOON_V38_REFRESH_AVAILABILITY?.();
 }
 // Tomorrow is rendered by the calendar-owned static plan; never append today's channels.
 if(previewTomorrow||host.querySelector('#v617TomorrowPlan')){renderTomorrowPlan(host);return;}
 const lang=language(),words=({
  ja:['WEB受付','LINE・現地受付','7:00〜','9:30〜'],
  en:['WEB tickets','LINE / On-site','From 7:00','From 9:30'],
  'zh-CN':['WEB取号','LINE／现场','7:00起','9:30起'],
  ko:['WEB 접수','LINE·현장 접수','7:00부터','9:30부터'],
  vi:['Vé WEB','LINE / Tại chỗ','Từ 7:00','Từ 9:30'],
  ne:['WEB दर्ता','LINE / स्थलमै','७:०० बाट','९:३० बाट'],
  kmr:['Tomarkirina WEB','LINE / li cihê','Ji 7:00','Ji 9:30']
 })[lang]||['WEB tickets','LINE / On-site','From 7:00','From 9:30'];
 let view=host.querySelector('#v616BookingChannels');
 if(!view){view=elem('section','v616-booking-channels');view.id='v616BookingChannels';
  view.setAttribute('aria-label','WEB・LINE受付の開始時間');
  host.insertBefore(view,host.firstElementChild);
 }
 const signature=JSON.stringify([profile?.key||'',words]);
 if(view.dataset.signature===signature)return;
 view.dataset.signature=signature;
 view.replaceChildren();
 const channels=(profile&&profile.key!=='CLOSED')?[
  ...(profile.rounds.some(r=>r.web)?[['web',words[0],words[2]]]:[]),
  ['line',words[1],words[3]]
 ]:[];
 for(const [key,label,hours] of channels){
  const panel=elem('div','v616-booking-panel');panel.dataset.channel=key;
  const top=elem('div','v616-booking-head');
  top.append(elem('strong','v616-booking-title',label),elem('small','v616-booking-hours',hours));
  panel.appendChild(top);view.appendChild(panel);
 }
}
function renderRequiredAccess(){
 document.getElementById('v615EssentialAccess')?.remove();
}

function apply(){
 const shell=document.getElementById('v58Flow'),primary=document.getElementById('v58Primary');
 const day=document.getElementById('v58DayZone'),sessions=document.getElementById('v58SessionsZone');
 if(shell&&primary&&day&&sessions){
  if(shell.firstElementChild!==day)shell.insertBefore(day,shell.firstElementChild);
  if(day.nextElementSibling!==sessions)shell.insertBefore(sessions,day.nextSibling);
 }
 const fold=document.getElementById('v59SlotsFold');
 if(fold&&!fold.open)fold.open=true;
 translateBusiness();buildBoard();renderBookingChannels();renderRequiredAccess();renderRetryState();
 // Always show both WEB and LINE channels, including safely labeled
 // unpublished or unverified states, instead of hiding the whole HOME section.
 if(sessions?.hidden)sessions.hidden=false;
 if(fold&&!fold.open)fold.open=true;
}
// Do not replace a usable link with its cosmetic compact clone between
// pointerdown and click. Actual availability updates remain authoritative.
let pressing=false,pressTimer=0,pending=false;
function finishPress(){if(!pressing)return;clearTimeout(pressTimer);pressTimer=setTimeout(()=>{pressing=false;schedule()},0)}
root.addEventListener('pointerdown',e=>{if(e.target?.closest?.('#v38Slots a[href*="airwait.jp"]')){pressing=true;clearTimeout(pressTimer);pressTimer=setTimeout(()=>{pressing=false;schedule()},1500)}},true);
window.addEventListener('pointerup',finishPress,true);
window.addEventListener('pointercancel',finishPress,true);
function schedule(){if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;if(!pressing)apply()})}
let lastPublicRetry=0;
root.addEventListener('click',e=>{
 if(!e.target?.closest?.('#v615RetrySlots'))return;
 if(Date.now()-lastPublicRetry<15000){e.stopImmediatePropagation();return}
 lastPublicRetry=Date.now();
},true);
// Keyboard access for the tap-to-open LINE/onsite panels.
root.addEventListener('keydown',e=>{
 if(e.key!=='Enter'&&e.key!==' ')return;
 const target=e.target?.closest?.('[data-v615-nav]');
 if(!target||e.target!==target)return;
 e.preventDefault();target.click();
});
root.addEventListener('click',e=>{
 const button=e.target?.closest?.('[data-v615-retry]');if(!button)return;
 if(button.disabled)return;
 button.disabled=true;button.textContent='確認しています…';
 if(button.dataset.v615Retry==='call'){window.ASOBOON_V13_HOME_STATUS?.refresh?.()}
 else document.querySelector('#v615RetrySlots')?.click();
 setTimeout(()=>{if(button.isConnected){button.disabled=false;button.textContent='今すぐ再確認 ↻'}},9000);
});
new MutationObserver(schedule).observe(root,{childList:true,subtree:true});
for(const event of ['asoboon:language-changed','asoboon:v8-home-status','asoboon:v2-route-rendered','ac'])window.addEventListener(event,schedule);
schedule();
window.ASOBOON_HOME_FORECAST=Object.freeze({version:'6.14',basePeople:320,method:'remaining-proxy',bookedVerifiedOnly:false});
})();
