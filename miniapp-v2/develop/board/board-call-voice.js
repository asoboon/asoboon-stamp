/* Local pre-rendered VOICEVOX:春日部つむぎ (ノーマル). No runtime TTS or external data. */
(()=>{'use strict';
const BASE=new URL('./assets/call-voice/',document.currentScript.src);
let ctx=null,buffer=null,index=null,loading=null,lastError='',enabled=true,started=0,completed=0;
let activeSources=[];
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
 const b=document.getElementById('callVoiceToggle');
 if(b){b.textContent=!enabled?'音声OFF':ctx?.state==='running'&&buffer?'音声ON':'音声を有効にする';b.dataset.ready=String(enabled&&ctx?.state==='running'&&!!buffer)}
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
  index=map;buffer=audio;update();
 })().catch(e=>{lastError=String(e.message||e);loading=null;update()});
 return loading;
}
function silence(){for(const s of activeSources){s.onended=null;try{s.stop()}catch{}}activeSources=[]}
function prepare(value){
 if(!enabled||!ctx||ctx.state!=='running'||!buffer||document.hidden)return null;
 const keys=plan(value);
 if(!keys||keys.some(k=>!index[k]))return null;
 // Pause only between utterances; number pieces retain their own short boundaries.
 const items=keys.map(k=>({key:k,start:index[k][0],length:index[k][1],gap:k==='chime'?.20:k==='suffix'||k==='guide'?.26:k==='prefix'?.06:.015}));
 return {items,duration:items.reduce((sum,x)=>sum+x.length+x.gap,0)};
}
function play(prepared){
 if(!prepared||!enabled||ctx?.state!=='running'||document.hidden)return Promise.resolve(false);
 silence();started++;
 return new Promise(resolve=>{
  let t=ctx.currentTime+.06;
  try{
   for(const item of prepared.items){
    const s=ctx.createBufferSource();s.buffer=buffer;s.connect(ctx.destination);
    s.start(t,item.start,item.length);activeSources.push(s);t+=item.length+item.gap;
   }
   let done=false;
   const finish=ok=>{if(done)return;done=true;clearTimeout(timer);silence();if(ok)completed++;resolve(ok)};
   const timer=setTimeout(()=>finish(false),Math.ceil((prepared.duration+2)*1000));
   activeSources.at(-1).onended=()=>finish(true);
  }catch(e){lastError=String(e.message||e);silence();resolve(false)}
 });
}
function mount(){
 const footer=document.querySelector('.board-footer');
 if(!footer)return;
 const wrap=document.createElement('span');wrap.className='board-call-voice-control';
 const b=document.createElement('button');b.type='button';b.id='callVoiceToggle';
 b.addEventListener('click',()=>{
  if(enabled&&ctx?.state==='running'&&buffer){enabled=false;silence();update();return}
  enabled=true;
  try{const c=context();void c.resume().catch(e=>{lastError=String(e.message||e);update()});void preload()}catch(e){lastError=String(e.message||e)}
  update();
 });
 const credit=document.createElement('small');credit.textContent='VOICEVOX:春日部つむぎ';wrap.append(b,credit);const center=footer.querySelector('.footer-center');(center||footer).append(wrap);
 try{context();void preload()}catch(e){lastError=String(e.message||e)}
 update();
}
document.addEventListener('pointerdown',e=>{if(enabled&&ctx?.state!=='running'&&!e.target.closest?.('#callVoiceToggle')){try{void context().resume().catch(()=>{});void preload()}catch{}}},{capture:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)silence()});
window.addEventListener('pagehide',silence);
window.ASOBOON_BOARD_CALL_VOICE=Object.freeze({numberParts,plan,prepare,play,diagnostics:()=>({enabled,ready:!!buffer,state:ctx?.state||'none',started,completed,lastError})});
mount();
})();
