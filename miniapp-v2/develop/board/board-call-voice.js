/* Local pre-rendered VOICEVOX:春日部つむぎ (ノーマル). No runtime TTS or external data. */
(()=>{'use strict';
const BASE=new URL('./assets/call-voice/',document.currentScript.src);
let ctx=null,buffer=null,index=null,loading=null,lastError='',started=0,completed=0;
let activeSources=[],callFinish=null,output=null;
let trustedGesture=false,automaticStart=false,audioStatus='loading',callLoadFailed=false,announcementLoadFailed=false;
const GAIN=2,MIN_GAP=30000,MAX_GAP=60000,ANNOUNCEMENT_COUNT=10;
let announcementFast=false;
let announcementBuffers=[],announcementLoading=null,announcementSource=null,announcementAllowed=false,announcementFreshUntil=0,announcementTimer=0,announcementBag=[],lastAnnouncement=-1,announcementPlayed=0,announcementInterrupted=0,callReserved=false;
function connect(source){
 if(!output){const gain=ctx.createGain();gain.gain.value=GAIN;const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-3;limiter.knee.value=0;limiter.ratio.value=20;limiter.attack.value=.001;limiter.release.value=.08;gain.connect(limiter);limiter.connect(ctx.destination);output=gain}
 source.connect(output);
}
function stopAnnouncement(){
 if(!announcementSource)return;
 const source=announcementSource;announcementSource=null;source.onended=null;
 try{source.stop()}catch{}try{source.disconnect()}catch{}
 announcementInterrupted++;
}
function delayAnnouncement(){
 clearTimeout(announcementTimer);
 const scale=announcementFast?1/3:1;
 announcementTimer=setTimeout(tickAnnouncement,(MIN_GAP+Math.random()*(MAX_GAP-MIN_GAP))*scale);
}
function announcementReady(){
 const fx=window.ASOBOON_BOARD_ANIMATIONS?.getDiagnostics?.();
 return announcementAllowed&&Date.now()<announcementFreshUntil&&ctx?.state==='running'&&!document.hidden&&!callReserved&&!activeSources.length&&!fx?.running&&!fx?.queuedNow;
}
function chooseAnnouncement(){
 if(!announcementBag.length){
  announcementBag=Array.from({length:ANNOUNCEMENT_COUNT},(_,i)=>i);
  for(let i=announcementBag.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[announcementBag[i],announcementBag[j]]=[announcementBag[j],announcementBag[i]]}
  if(announcementBag[0]===lastAnnouncement)[announcementBag[0],announcementBag[1]]=[announcementBag[1],announcementBag[0]];
 }
 return announcementBag.shift();
}
async function preloadAnnouncements(){
 if(announcementLoading)return announcementLoading;
 announcementLoading=(async()=>{
  const c=context();
  const responses=await Promise.all(Array.from({length:ANNOUNCEMENT_COUNT},(_,i)=>fetch(new URL('announcements/'+String(i+1).padStart(2,'0')+'.mp3?v=20261206b',BASE))));
  if(responses.some(r=>!r.ok))throw Error('announcement assets unavailable');
  announcementBuffers=await Promise.all(responses.map(async r=>c.decodeAudioData(await r.arrayBuffer())));
  announcementLoadFailed=false;update();
 })().catch(e=>{lastError=String(e.message||e);announcementLoading=null;announcementLoadFailed=true;update();});
 return announcementLoading;
}
function tickAnnouncement(){
 if(!announcementAllowed)return;
 if(announcementBuffers.length!==ANNOUNCEMENT_COUNT)void preloadAnnouncements();
 if(!announcementReady()||announcementSource||announcementBuffers.length!==ANNOUNCEMENT_COUNT){delayAnnouncement();return}
 const i=chooseAnnouncement();
 try{
  const source=ctx.createBufferSource();source.buffer=announcementBuffers[i];connect(source);
  announcementSource=source;lastAnnouncement=i;announcementPlayed++;
  source.onended=()=>{if(announcementSource===source){announcementSource=null;source.disconnect();delayAnnouncement()}};
  source.start();
 }catch(e){lastError=String(e.message||e);stopAnnouncement();delayAnnouncement()}
}
function setAnnouncementContext(allowed,fast=false){
 const was=announcementAllowed,changed=announcementFast!==!!fast;announcementAllowed=!!allowed;announcementFast=!!fast;
 announcementFreshUntil=allowed?Date.now()+25000:0;
 if(!allowed){clearTimeout(announcementTimer);stopAnnouncement()}
 else {if(announcementBuffers.length!==ANNOUNCEMENT_COUNT)void preloadAnnouncements();if((!was||changed)&&!announcementSource&&!callReserved&&!document.hidden)delayAnnouncement()}
 update();
}
function reserveCall(){callReserved=true;stopAnnouncement();clearTimeout(announcementTimer)}
function releaseCall(){callReserved=false;if(announcementAllowed)delayAnnouncement()}

function small(n){
 const result=[];
 for(const place of [1000,100,10,1]){
  const d=Math.floor(n/place)%10;
  if(d)result.push(String(d*place));
 }
 return result;
}
function numberParts(value){
 const raw=String(value).trim();
 // Reject non-numeric IDs instead of calling the wrong customer.
 const m=/^()([0-9]{1,6})$/.exec(raw);
 if(!m)return null;
 const digits=m[2],n=Number(digits),head=Math.floor(n/10000),tail=n%10000;
 const zeros=digits.length-String(n).length;
 // Preserve identity for zero-padded IDs; remaining value is read numerically.
 return [...(m[1]?[m[1]]:[]),...Array(Math.max(0,zeros)).fill('0'),...(n===0?['0']:[...(head?[...small(head),'man']:[]),...small(tail)])];
}
function plan(value){
 const parts=numberParts(value);
 return parts?['chime','prefix',...parts,'suffix','guide','prefix',...parts,'suffix']:null;
}
function update(){
 const running=ctx?.state==='running';
 if(running&&!trustedGesture&&!window.navigator?.userActivation?.hasBeenActive)automaticStart=true;
 const assetsReady=!!buffer&&(!announcementAllowed||announcementBuffers.length===ANNOUNCEMENT_COUNT);
 const footer=document.querySelector('.board-footer');
 if(footer)footer.dataset.audioReady=String(running&&!!buffer);
 audioStatus=!running&&ctx?'blocked':callLoadFailed||announcementLoadFailed?'error':!assetsReady?'loading':automaticStart?'auto':'manual';
 const indicator=document.getElementById('boardAudioStatus');
 if(indicator){
  const labels={auto:'自動再生 ON',manual:'手動許可済み',blocked:'音声停止中',loading:'音声確認中',error:'音声読込エラー'};
  if(indicator.dataset.state!==audioStatus){indicator.dataset.state=audioStatus;indicator.textContent=labels[audioStatus]}
 }
}
function context(){
 if(!ctx){const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Web Audio unavailable');ctx=new C();ctx.onstatechange=update}
 return ctx;
}
async function preload(){
 if(!loading)loading=(async()=>{
  const c=context();
  const [a,b]=await Promise.all([fetch(new URL('index.json?v=20261129b',BASE)),fetch(new URL('sprite.mp3?v=20261129b',BASE))]);
  if(!a.ok||!b.ok)throw Error('call voice assets unavailable');
  const map=await a.json();const audio=await c.decodeAudioData(await b.arrayBuffer());
  for(const [key,v] of Object.entries(map))if(!Array.isArray(v)||v.length!==2||!Number.isFinite(v[0])||!(v[1]>0)||v[0]<0||v[0]+v[1]>audio.duration+.05)throw Error('invalid voice segment '+key);
  index=map;buffer=audio;callLoadFailed=false;update();
 })().catch(e=>{lastError=String(e.message||e);loading=null;callLoadFailed=true;update()});
 return loading;
}
function silence(){if(callFinish){const finish=callFinish;callFinish=null;finish(false)}for(const s of activeSources){s.onended=null;try{s.stop()}catch{}try{s.disconnect()}catch{}}activeSources=[]}
function prepare(value){
 if(!ctx||ctx.state!=='running'||!buffer||document.hidden)return null;
 const keys=plan(value);
 if(!keys||keys.some(k=>!index[k]))return null;
 // Pause only between utterances; number pieces retain their own short boundaries.
 const items=keys.map(k=>({key:k,start:index[k][0],length:index[k][1],gap:k==='chime'?.20:k==='suffix'||k==='guide'?.26:k==='prefix'?.06:.015}));
 return {items,duration:items.reduce((sum,x)=>sum+x.length+x.gap,0)};
}
function play(prepared){
 if(!prepared||ctx?.state!=='running'||document.hidden)return Promise.resolve(false);
 stopAnnouncement();silence();started++;
 return new Promise(resolve=>{
  let t=ctx.currentTime+.06;
  try{
   for(const item of prepared.items){
    const s=ctx.createBufferSource();s.buffer=buffer;connect(s);
    s.start(t,item.start,item.length);activeSources.push(s);t+=item.length+item.gap;
   }
   let done=false;
   const finish=ok=>{if(done)return;done=true;clearTimeout(timer);callFinish=null;silence();if(ok)completed++;resolve(ok)};
   callFinish=finish;
   const timer=setTimeout(()=>finish(false),Math.ceil((prepared.duration+2)*1000));
   activeSources.at(-1).onended=()=>finish(true);
  }catch(e){lastError=String(e.message||e);silence();resolve(false)}
 });
}
function unlockAudio(event){
 if(event?.isTrusted){trustedGesture=true;if(ctx?.state!=='running')automaticStart=false;}
 try{const c=context();if(c.state!=='running')void c.resume().catch(e=>{lastError=String(e.message||e);update()});void preload()}catch(e){lastError=String(e.message||e);callLoadFailed=true}
 update();
}
function mount(){
 const footer=document.querySelector('.board-footer');
 if(footer){
  const wrap=document.createElement('span');wrap.className='board-call-voice-control';
  const indicator=document.createElement('span');indicator.id='boardAudioStatus';indicator.className='board-audio-status';indicator.setAttribute('role','status');indicator.textContent='音声確認中';
  const credit=document.createElement('small');credit.textContent='VOICEVOX:春日部つむぎ';wrap.append(indicator,credit);const center=footer.querySelector('.footer-center');(center||footer).append(wrap);
 }
 unlockAudio();
}
for(const event of ['pointerdown','pointerup','keydown','touchend'])document.addEventListener(event,unlockAudio,{capture:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden){silence();stopAnnouncement();clearTimeout(announcementTimer)}else {unlockAudio();if(announcementAllowed)delayAnnouncement()}});
window.addEventListener('pagehide',()=>{silence();stopAnnouncement();clearTimeout(announcementTimer)});
window.ASOBOON_BOARD_CALL_VOICE=Object.freeze({numberParts,plan,prepare,play,reserveCall,releaseCall,setAnnouncementContext,diagnostics:()=>({enabled:true,audioStatus,automaticStart,ready:!!buffer,state:ctx?.state||'none',started,completed,lastError,gain:GAIN,announcementReady:announcementBuffers.length===ANNOUNCEMENT_COUNT,announcementPlaying:!!announcementSource,announcementPlayed,announcementInterrupted,announcementAllowed,minGap:announcementFast?MIN_GAP/3:MIN_GAP,maxGap:announcementFast?MAX_GAP/3:MAX_GAP,announcementFast,callReserved})});
mount();
})();
