const assert=require('node:assert/strict'), vm=require('node:vm'),fs=require('node:fs');
(async()=>{
let timers=new Map(),id=0,now=0,created=[],gainValue,fetches=[];
const node=()=>({connect(){},disconnect(){}});
class Audio {
 constructor(){this.state='running';this.currentTime=0;this.destination=node()}
 resume(){return Promise.resolve()}
 decodeAudioData(){return Promise.resolve({duration:40})}
 createGain(){const n=node();n.gain={set value(v){gainValue=v}};return n}
 createDynamicsCompressor(){return Object.assign(node(),Object.fromEntries(['threshold','knee','ratio','attack','release'].map(k=>[k,{value:0}])))}
 createBufferSource(){const n=Object.assign(node(),{start(){this.started=true},stop(){this.stopped=true}});created.push(n);return n}
}
const ctx={AudioContext:Audio,URL,Math,Date:{now:()=>now},document:{currentScript:{src:'https://local/board-call-voice.js'},hidden:false,querySelector:()=>null,getElementById:()=>null,addEventListener(){}},addEventListener(){},setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id},clearTimeout:i=>timers.delete(i),fetch:async u=>{fetches.push(String(u));return {ok:true,json:async()=>JSON.parse(fs.readFileSync('miniapp-v2/develop/board/assets/call-voice/index.json')),arrayBuffer:async()=>new ArrayBuffer(1)}}};
ctx.window=ctx;vm.runInNewContext(fs.readFileSync('miniapp-v2/develop/board/board-call-voice.js','utf8'),ctx);
const v=ctx.ASOBOON_BOARD_CALL_VOICE;
const flush=()=>new Promise(r=>setImmediate(r));
function tick(){const [key,t]=[...timers].find(([k,x])=>x.ms>=30000&&x.ms<=60000);timers.delete(key);now+=t.ms;v.setAnnouncementContext(true);t.fn()}
v.setAnnouncementContext(true);await flush();assert.equal(v.diagnostics().announcementReady,true);
assert.equal(fetches.filter(x=>x.includes('/announcements/')).length,10);
tick();assert.equal(v.diagnostics().announcementPlaying,true);assert.equal(gainValue,2);
let first=created.at(-1);v.reserveCall();assert(first.stopped);assert.equal(v.diagnostics().announcementPlaying,false);assert.equal(v.diagnostics().announcementInterrupted,1);
v.releaseCall();tick();assert(v.diagnostics().announcementPlaying);v.setAnnouncementContext(false);assert(!v.diagnostics().announcementPlaying);assert.equal(timers.size,0);
v.setAnnouncementContext(true);await flush();tick();assert(v.diagnostics().announcementPlaying);created.at(-1).onended();assert(!v.diagnostics().announcementPlaying);assert.equal(timers.size,1);
assert.equal(v.diagnostics().minGap,30000);assert.equal(v.diagnostics().maxGap,60000);
v.setAnnouncementContext(true,true);
assert.equal(v.diagnostics().minGap,10000);assert.equal(v.diagnostics().maxGap,20000);
assert.equal(timers.size,1);assert([...timers.values()].every(t=>t.ms>=10000&&t.ms<=20000));
const timerId=[...timers.keys()][0];v.setAnnouncementContext(true,true);assert.equal([...timers.keys()][0],timerId);
v.reserveCall();v.setAnnouncementContext(true,false);assert.equal(timers.size,0);
v.releaseCall();assert.equal(timers.size,1);assert([...timers.values()].every(t=>t.ms>=30000&&t.ms<=60000));
console.log('PASS: preload 10, random timer range, gain 2, CALL preemption, disable, restart, end cleanup');
})().catch(e=>{console.error(e);process.exitCode=1});
