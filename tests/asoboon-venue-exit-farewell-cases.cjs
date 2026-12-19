const {test,expect}=require('@playwright/test');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const farewellUrl=pathToFileURL(path.resolve('jounaisetumei-core.html')).href;

for(const [route,steps,en,ko,ja] of [
 ['family',3,['Have a good outing!','We look forward to welcoming you back.'],['다녀오세요!','다시 오시길 기다리겠습니다.'],['いってらっしゃいませ！','お戻りをお待ちしております。']],
 ['leave',2,['Thank you for visiting!','Please come play again!'],['이용해 주셔서 감사합니다!','또 놀러 오세요!'],['ご利用ありがとうございました！','また遊びに来てくださいね。']]
]){
 test('farewell switches heading, detail and accessible return button without leaving '+route,async({page})=>{
  await page.goto(farewellUrl);
  const root=page.locator('#exitGuideV2');
  const select=lang=>page.locator('#eg-final-languages [data-locale="'+lang+'"]').click();
  const next=root.locator('[data-stepper-action="next"]');
  const farewell=root.locator('.eg-farewell');
  const returnAction=root.locator('.eg-stepper-next[data-guide="home"]');
  await select('en');
  await root.locator('[data-guide="'+route+'"]').click();
  for(let i=0;i<steps;i++)await next.click();
  for(const [lang,copy,back] of [['en',en,'Back to guide'],['ko',ko,'안내 처음으로'],['ja',ja,'案内トップに戻る'],['en',en,'Back to guide']]){
   if(await root.getAttribute('lang')!==lang)await select(lang);
   await expect(root).toHaveAttribute('lang',lang);
   await expect(root).toHaveAttribute('data-guide-screen',route);
   await expect(farewell.locator('strong')).toHaveText(copy[0]);
   await expect(farewell.locator('p')).toHaveText(copy[1]);
   await expect(returnAction).toHaveAccessibleName(back);
   await expect(returnAction).toBeVisible();
  }
  await returnAction.click();
  await expect(root.locator('.eg-choice')).toHaveCount(3);
  await expect(farewell).toHaveCount(0);
  await expect(root).toHaveAttribute('lang','en');
 });
}
