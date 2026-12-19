const {test:voiceTest,expect:voiceExpect}=require('@playwright/test');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const audioUrl=pathToFileURL(path.resolve('jounaisetumei-core.html')).href;
const manifest=require('../assets/owner-voice/manifest.json');
const langs=['ja','en','zh','vi','ko','ne','tl','my'];

function expected(lang,route,step=null){
  const row=manifest.allPromptTexts[lang].find(x=>x.route===route&&(x.step||null)===(step||null));
  voiceExpect(row,'missing voice mapping '+lang+'/'+route+'/'+step).toBeDefined();
  return row;
}
async function snapshot(page){
  return page.evaluate(()=>({
    state:window.__ASOBOON_OWNER_VOICE__.state(),
    plays:window.__ownerPlayed.slice(),
    pauses:window.__ownerPaused.slice(),
    oldSpeech:window.__oldSpeech.length,
    spoken:window.__oldSpeech.slice(),
    sfx:window.__ASOBOON_AUDIO__.state()
  }));
}
function checkPlay(snap,lang,route,step=null){
  const row=expected(lang,route,step);
  voiceExpect(snap.state.productionEnabled).toBe(true);
  voiceExpect(snap.state.lang).toBe(lang);
  voiceExpect(snap.state.lastFile).toBe('./assets/owner-voice/'+row.file);
  voiceExpect(snap.plays.at(-1).src).toContain('/assets/owner-voice/'+row.file);
  voiceExpect(snap.plays.at(-1).src).toContain('female_voice=20261113-v8-boosted');
  voiceExpect(snap.plays.at(-1).volume).toBeGreaterThan(0);
  voiceExpect(snap.oldSpeech,'native speechSynthesis must not replace owner voice').toBe(0);
  voiceExpect(snap.state.missing).toBe(0);
  voiceExpect(snap.state.playbackErrors).toBe(0);
  return row;
}

const localeCode={ja:'ja-JP',en:'en-US',zh:'zh-CN',vi:'vi-VN',ko:'ko-KR',ne:'ne-NP',tl:'fil-PH',my:'my-MM'};
function checkFreshSpeech(before,after,lang,phrase){
  voiceExpect(after.state.lang).toBe(lang);
  voiceExpect(after.plays.length,'changed wording must not replay an old track').toBe(before.plays.length);
  voiceExpect(after.state.lastFile,'no stale previous track in the playback state').toBe('');
  voiceExpect(after.oldSpeech,'one utterance on this tap').toBe(before.oldSpeech+1);
  voiceExpect(after.spoken.at(-1).lang).toBe(localeCode[lang]);
  voiceExpect(after.spoken.at(-1).text).toContain(phrase);
}
voiceTest.describe('venue tablet owner-voice and per-step SFX',()=>{
  voiceTest.use({viewport:{width:1194,height:834},reducedMotion:'no-preference'});
  voiceTest.beforeEach(async({page})=>{
    await page.addInitScript(()=>{
      window.__ownerPlayed=[];
      window.__ownerPaused=[];
      const oldPause=HTMLMediaElement.prototype.pause;
      HTMLMediaElement.prototype.pause=function(){window.__ownerPaused.push(this.src);return oldPause.call(this);};
      window.__oldSpeech=[];
      HTMLMediaElement.prototype.play=function(){
        window.__ownerPlayed.push({src:this.src,volume:this.volume});
        return Promise.resolve();
      };
      Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
        getVoices:()=>[],cancel:()=>{},
        speak:utter=>window.__oldSpeech.push({text:utter.text,lang:utter.lang})
      }});
      window.SpeechSynthesisUtterance=class SpeechSynthesisUtterance{constructor(text){this.text=text;}};
    });
    await page.goto(audioUrl);
    await page.waitForFunction(()=>window.__ASOBOON_OWNER_VOICE__?.state().productionEnabled);
  });

  voiceTest('first choice plays STEP 1; Next/back changes owner audio and keeps light cue',async({page})=>{
    const root=page.locator('#exitGuideV2');
    await root.locator('[data-guide="family"]').click();
    let info=await snapshot(page);
    voiceExpect(info.plays.length).toBe(1);
    voiceExpect(info.pauses.length,'same-language refresh must not stop narration').toBe(0);
    const first=checkPlay(info,'ja','family');
    voiceExpect(first.text).toContain('ロッカーの荷物を全部出す');
    voiceExpect(first.text).toContain('一時退場中も利用時間は進みます。');
    await root.locator('[data-stepper-action="next"]').click();
    let next=await snapshot(page);
    checkFreshSpeech(info,next,'ja','レシートが再入場のチケットです。');
    voiceExpect(next.sfx.lastDestination).toBe('family-step');
    await root.locator('[data-stepper-action="next"]').click();
    info=next;next=await snapshot(page);
    checkFreshSpeech(info,next,'ja','受付でレシートを見せてください。');
    await root.locator('[data-stepper-action="prev"]').click();
    checkFreshSpeech(next,await snapshot(page),'ja','レシートが再入場のチケットです。');
  });

  voiceTest('all eight languages select only current language audio on real visitor taps',async({page})=>{
    const root=page.locator('#exitGuideV2');
    const phrases=['レシートが再入場のチケットです。','The receipt is your re-entry ticket.','收据就是再次入场的凭证。','Biên lai là vé vào lại của bạn.','영수증이 재입장 티켓입니다.','रसिद नै पुनः प्रवेश टिकट हो।','Ang resibo ang inyong tiket sa muling pagpasok.','ပြေစာသည် ပြန်လည်ဝင်ခွင့်လက်မှတ်ဖြစ်သည်။'];
    for(let i=0;i<langs.length;i++){
      const lang=langs[i];
      await page.locator('#eg-final-languages [data-locale="'+lang+'"]').click();
      const before=await snapshot(page);
      await root.locator('[data-guide="family"]').click();
      const after=await snapshot(page);
      if(after.plays.length>before.plays.length){
        voiceExpect(after.plays.length).toBe(before.plays.length+1);
        voiceExpect(after.plays.at(-1).src).toContain('/assets/owner-voice/'+expected(lang,'family').file);
        voiceExpect(after.oldSpeech).toBe(before.oldSpeech);
      }else{
        const title=(await root.locator('.eg-step:not([hidden]) strong').textContent()).trim();
        checkFreshSpeech(before,after,lang,title);
      }
      await root.locator('[data-stepper-action="next"]').click();
      checkFreshSpeech(after,await snapshot(page),lang,phrases[i]);
      await root.locator('[data-guide="home"]').first().click();
    }
  });

  voiceTest('mute silences speech, then resumes only on an explicit tap',async({page})=>{
    const root=page.locator('#exitGuideV2');
    await root.locator('[data-guide="family"]').click();
    const initial=await snapshot(page);
    voiceExpect(initial.plays.length).toBe(1);
    await page.locator('#eg-audio-toggle').click();
    const stopped=await snapshot(page);
    voiceExpect(stopped.pauses.length,'mute must stop in-flight recording').toBeGreaterThan(initial.pauses.length);
    await root.locator('[data-stepper-action="next"]').click();
    const muted=await snapshot(page);
    voiceExpect(muted.plays.length).toBe(initial.plays.length);
    voiceExpect(muted.oldSpeech).toBe(initial.oldSpeech);
    voiceExpect(muted.sfx.enabled).toBe(false);
    await page.locator('#eg-audio-toggle').click();
    const enabled=await snapshot(page);
    voiceExpect(enabled.oldSpeech).toBe(initial.oldSpeech);
    await root.locator('[data-stepper-action="next"]').click();
    checkFreshSpeech(enabled,await snapshot(page),'ja','すべてのホルダーを返却ボックスへ入れてください。');
  });

  voiceTest('leave always speaks no re-entry; adult route does not play removed question',async({page})=>{
    const root=page.locator('#exitGuideV2');
    await root.locator('[data-guide="leave"]').click();
    const first=await snapshot(page);
    voiceExpect(checkPlay(first,'ja','leave').text).toContain('再入場はできません。');
    await root.locator('[data-stepper-action="next"]').click();
    checkFreshSpeech(first,await snapshot(page),'ja','再入場はできません。');
    await root.locator('[data-guide="home"]').first().click();
    const before=await snapshot(page);
    await root.locator('[data-guide="adult"]').click();
    const adult=await snapshot(page);
    if(adult.plays.length>before.plays.length){
      voiceExpect(adult.plays.at(-1).src).toContain('/assets/owner-voice/'+expected('ja','adult-yes').file);
      voiceExpect(adult.oldSpeech).toBe(before.oldSpeech);
    }else{
      checkFreshSpeech(before,adult,'ja','黄色ホルダー');
    }
    await voiceExpect(root.locator('.eg-question')).toHaveCount(0);
    await voiceExpect(root.getByText('黄色ホルダーがない場合は、外出前に受付スタッフへ確認してください。')).toBeVisible();
  });

  voiceTest('switching language cancels the prior owner recording',async({page})=>{
    const root=page.locator('#exitGuideV2');
    await root.locator('[data-guide="family"]').click();
    const initial=await snapshot(page);
    voiceExpect(initial.pauses.length).toBe(0);
    await page.locator('#eg-final-languages [data-locale="en"]').click();
    await page.waitForFunction(()=>window.__ASOBOON_OWNER_VOICE__?.state().lang==='en');
    await voiceExpect.poll(async()=>(await snapshot(page)).pauses.length).toBeGreaterThan(initial.pauses.length);
  });

  voiceTest('all 72 owner audio assets exist, without publishing reference recordings',()=>{
    voiceExpect(manifest.enabled).toBe(true);
    voiceExpect(manifest.readyCount).toBe(72);
    voiceExpect(manifest.voiceEdition).toBe("female-v5-20261112");
    voiceExpect(fs.readFileSync("jounaisetumei-core.html","utf8")).toContain("VOICEVOX:春日部つむぎ");
    for(const lang of langs){
      const rows=manifest.allPromptTexts[lang];
      voiceExpect(rows).toHaveLength(9);
      for(const row of rows){
        const file=path.resolve('assets/owner-voice',row.file);
        voiceExpect(fs.statSync(file).size).toBeGreaterThan(1000);
        voiceExpect(manifest.entries[lang][row.text]).toBe('./assets/owner-voice/'+row.file);
      }
    }
    const assets=path.resolve('assets/owner-voice');
    voiceExpect(fs.readdirSync(assets,{recursive:true}).some(x=>/\.(?:wav|m4a)$/i.test(x))).toBe(false);
  });
});
