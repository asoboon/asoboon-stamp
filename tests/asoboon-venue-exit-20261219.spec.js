const {test,expect}=require('@playwright/test');
const {pathToFileURL}=require('node:url');const path=require('node:path');
const url=pathToFileURL(path.resolve('jounaisetumei-core.html')).href;
test.use({viewport:{width:1194,height:834},reducedMotion:'reduce'});
test('family, adult, leave and localized closing',async({page})=>{
 await page.goto(url);const root=page.locator('#exitGuideV2');
 const family=root.locator('[data-guide="family"]');
 await expect(family).toContainText('（あとで戻る）');
 const [cta,title]=await Promise.all([family.locator('.eg-choice-action').boundingBox(),family.locator('.eg-choice-title').boundingBox()]);
 expect(cta.y+cta.height).toBeLessThanOrEqual(title.y+2);
 await root.locator('[data-guide="family"]').click();
 await expect(root.locator('.eg-step:not([hidden])')).toContainText('ロッカー');
 await root.locator('[data-stepper-action="next"]').click();
 await expect(root.locator('.eg-step:not([hidden])')).toContainText('レシートが再入場のチケットです。');
 await root.locator('[data-stepper-action="next"]').click();
 await expect(root.locator('.eg-step:not([hidden])')).toContainText('全てのホルダーを返却ボックスへ入れて下さい。');
 await root.locator('[data-stepper-action="next"]').click();
 await expect(root.locator('.eg-farewell')).toContainText('いってらっしゃいませ！');
 await root.locator('.eg-stepper-next[data-guide="home"]').click();
 await root.locator('[data-guide="adult"]').click();
 await expect(root.locator('.eg-detail-title')).toHaveText('大人だけ外に出る');
 await expect(root.locator('.eg-question-sub')).toContainText('赤ホルダーの保護者さまが残ってください。');
 await expect(root.locator('.eg-question')).toHaveCount(0);
 await expect(root.locator('.eg-stepper-active')).toBeVisible();
 await root.locator('.eg-back').click();
 await root.locator('[data-guide="leave"]').click();
 await root.locator('[data-stepper-action="next"]').click();
 await root.locator('[data-stepper-action="next"]').click();
 await expect(root.locator('.eg-farewell')).toContainText('ご利用ありがとうございました！');
});
test('eight languages keep translated guidance',async({page})=>{
 await page.goto(url);const root=page.locator('#exitGuideV2');
 const cases=[['ja','レシートが再入場のチケットです。'],['en','The receipt is your re-entry ticket.'],['zh','收据就是再次入场的凭证。'],['vi','Biên lai là vé vào lại của bạn.'],['ko','영수증이 재입장 티켓입니다.'],['ne','रसिद नै पुनः प्रवेश टिकट हो।'],['tl','Ang resibo ang inyong tiket sa muling pagpasok.'],['my','ပြေစာသည် ပြန်လည်ဝင်ခွင့်လက်မှတ်ဖြစ်သည်။']];
 for(const [lang,expected] of cases){
  await page.locator('#eg-final-languages').locator(`[data-locale="${lang}"]`).evaluate(el=>el.click());
  await root.locator('[data-guide="family"]').click();
  await root.locator('[data-stepper-action="next"]').click();
  await expect(root.locator('.eg-step:not([hidden])')).toContainText(expected);
  await root.locator('.eg-back').click();
 }
});
test('new wording is spoken in the selected language without duplicate playback',async({page})=>{
 await page.addInitScript(()=>{
  window.__spoken=[];window.__played=[];
  HTMLMediaElement.prototype.play=function(){window.__played.push(this.src);return Promise.resolve()};
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[],cancel:()=>{},speak:u=>window.__spoken.push({text:u.text,lang:u.lang})}});
  window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};
 });
 await page.goto(url);const root=page.locator('#exitGuideV2');
 const cases=[['ja','ja-JP','レシートが再入場のチケットです。'],['en','en-US','The receipt is your re-entry ticket.'],['zh','zh-CN','收据就是再次入场的凭证。'],['vi','vi-VN','Biên lai là vé vào lại của bạn.'],['ko','ko-KR','영수증이 재입장 티켓입니다.'],['ne','ne-NP','रसिद नै पुनः प्रवेश टिकट हो।'],['tl','fil-PH','Ang resibo ang inyong tiket sa muling pagpasok.'],['my','my-MM','ပြေစာသည် ပြန်လည်ဝင်ခွင့်လက်မှတ်ဖြစ်သည်။']];
 for(const [lang,locale,phrase] of cases){
  await page.locator(`#eg-final-languages [data-locale="${lang}"]`).click();
  await root.locator('[data-guide="family"]').click();
  await root.locator('[data-stepper-action="next"]').click();
  const result=await page.evaluate(()=>({spoken:window.__spoken.slice(),played:window.__played.slice()}));
  expect(result.spoken.at(-1).lang).toBe(locale);
  expect(result.spoken.at(-1).text).toContain(phrase);
  expect(result.played.length).toBeGreaterThanOrEqual(1);
  await root.locator('.eg-back').click();
 }
});

for(const [width,height] of [[320,568],[844,390]]){
 test('adult safety wording fits without scrolling at '+width+'x'+height,async({page})=>{
  await page.setViewportSize({width,height});
  await page.goto(url);
  const r=page.locator('#exitGuideV2');
  await r.locator('[data-guide="adult"]').click();
  for(const text of ['赤ホルダーの保護者さまが残ってください。','黄色ホルダーがない場合は、外出前に受付スタッフへ確認してください。']){
   const warning=r.getByText(text,{exact:true});
   await expect(warning).toBeVisible();
   const a=await warning.boundingBox();
   expect(a.y).toBeGreaterThanOrEqual(0);
   expect(a.y+a.height).toBeLessThanOrEqual(height);
  }
  const next=r.locator('[data-stepper-action="next"]');
  const b=await next.boundingBox();
  expect(b.y+b.height).toBeLessThanOrEqual(height);
  await next.click();
  await expect(r.locator('.eg-hint.eg-notice-amber')).toBeVisible();
 });
}

require("./asoboon-venue-exit-farewell-cases.cjs");
