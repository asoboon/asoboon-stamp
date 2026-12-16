const { test, expect } = require('@playwright/test');
const fs = require('node:fs');

const BASE = process.env.ASOBOON_BASE_URL || 'http://127.0.0.1:4173/miniapp-v2/develop/board/';

function payload(rows, options = {}) {
  const businessType = options.businessType || '土日祝日';
  const businessDate = options.businessDate || '2026-09-19';
  const activeKey = options.activeKey || '10:00';
  const definitions = businessType === '平日'
    ? [{ key: 'weekday', label: '本日の呼出状況' }]
    : businessType === '平日特定日'
      ? [{ key: '10:00', label: '10:00の回' }, { key: '13:30', label: '13:30の回' }]
      : businessType === '休館'
        ? []
        : [{ key: '10:00', label: '10:00の回' }, { key: '12:30', label: '12:30の回' }, { key: '15:00', label: '15:00の回' }];
  return {
    ok: true,
    fetchedAt: new Date().toISOString(),
    refreshAfterMs: 10000,
    businessDate,
    businessType,
    isClosed: businessType === '休館',
    waitingDedicated: {
      waitTypeId:'0022',
      label:'ご待機者専用',
      count:(options.waitingDedicatedRows || []).length,
      rows:options.waitingDedicatedRows || [],
    },
    slots: definitions.map(slot => ({
      ...slot,
      count: slot.key === activeKey ? rows.length : 0,
      rows: slot.key === activeKey ? rows : [],
    })),
  };
}

async function installBoard(page, sequence, { reducedMotion = false, cachedPayload = null, fixedIso = '2026-09-19T00:30:00.000Z' } = {}) {
  let index = 0;
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));

  if (reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.addInitScript(value => {
    window.__ASOBOON_BOARD_TEST_TIMING__ = true;
    const RealDate = Date;
    const fixed = new RealDate(value).valueOf();
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [fixed])); }
      static now() { return fixed; }
    };
  }, fixedIso);
  if (cachedPayload) {
    await page.addInitScript(value => {
      localStorage.setItem('asoboon_call_board_last_good_v1', JSON.stringify({
        savedAt: new Date('2026-09-19T00:29:30.000Z').valueOf(),
        data: value,
      }));
    }, cachedPayload);
  }

  await page.route('https://asoboon-miniapp-v2-develop-gateway.asoboon425.workers.dev/**', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('action') === 'boardStatus') {
      const body = sequence[Math.min(index, sequence.length - 1)];
      return route.fulfill({ status: body?.ok === false ? 503 : 200, contentType: 'application/json', body: JSON.stringify(body) });
    }
    return route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"TEST_OFFLINE"}' });
  });

  await page.route('**/miniapp-v2/develop/env.js*', async route => {
    const env = fs.readFileSync('miniapp-v2/develop/env.js', 'utf8');
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: env });
  });

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#queueGrid')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(window.ASOBOON_CALL_BOARD_TEST && window.ASOBOON_BOARD_EFFECTS && window.ASOBOON_BOARD_WORLD && window.ASOBOON_BOARD_CHARACTER_ASSETS && window.ASOBOON_BOARD_SOURCE_EFFECTS && window.ASOBOON_BOARD_CHARACTER_EVENTS && window.ASOBOON_BOARD_FOURTH_WALL_ASSETS && window.ASOBOON_BOARD_FOURTH_WALL_EVENTS && window.ASOBOON_BOARD_ANIMATIONS && window.ASOBOON_BOARD_IDLE_EVENTS && window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR && window.ASOBOON_BOARD_SHOW))).toBe(true);
  await page.evaluate(() => { window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.05,{persistValue:false}); window.ASOBOON_BOARD_ANIMATIONS.setRareEnabled(false); });

  return {
    pageErrors,
    next() { index = Math.min(index + 1, sequence.length - 1); },
    async refresh() { await page.evaluate(() => window.ASOBOON_CALL_BOARD_TEST.refresh()); },
  };
}

async function diagnostics(page) {
  return page.evaluate(() => window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics());
}

async function idleDiagnostics(page) {
  return page.evaluate(() => window.ASOBOON_BOARD_IDLE_EVENTS.getDiagnostics());
}

async function characterDiagnostics(page) {
  return page.evaluate(() => window.ASOBOON_BOARD_CHARACTER_EVENTS.getDiagnostics());
}

async function sourceFxDiagnostics(page) {
  return page.evaluate(() => window.ASOBOON_BOARD_SOURCE_EFFECTS.getDiagnostics());
}

async function waitForCharacterIdle(page) {
  await expect.poll(async () => (await characterDiagnostics(page)).running, { timeout: 7000 }).toBe(false);
  await expect(page.locator('.pc-sprite,.pc-giant-ball')).toHaveCount(0);
}

async function prepareIdleForTest(page, patch = {}) {
  await page.evaluate(config => {
    const idle = window.ASOBOON_BOARD_IDLE_EVENTS;
    idle.resetForTest();
    idle.setConfig({
      ANIMATION_ENABLED: true,
      ANIMATION_LEVEL: 1,
      IDLE_EVENTS_ENABLED: true,
      IDLE_EVENT_CHANCE: 1,
      RARE_EVENTS_ENABLED: true,
      INITIAL_QUIET_MS: 0,
      REAL_CHANGE_COOLDOWN_MS: 0,
      IDLE_POST_COOLDOWN_MIN_MS: 0,
      IDLE_POST_COOLDOWN_MAX_MS: 0,
      ...config,
    });
    idle.onBaseline();
    const director = window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR;
    if (director) {
      director.resetForTest();
      director.setConfig({
        weights: {
          WORLD: 1,
          POMPON_CAMEO: 0,
          CHIRU_CAMEO: 0,
          POMPON_STORY: 0,
          DUO_STORY: 0,
          RARE_STORY: 0,
        },
        REAL_CHANGE_COOLDOWN_MS: 0,
        CHARACTER_FORCE_AFTER_MS: 999999,
      });
    }
  }, patch);
}

async function waitForFxIdle(page) {
  await expect.poll(async () => (await diagnostics(page)).activeFx, { timeout: 7000 }).toBe(0);
  await expect.poll(async () => (await diagnostics(page)).running, { timeout: 4000 }).toBe(0);
  await expect(page.locator('.fx-card-ghost,.fx-canvas,.fx-onomatopoeia,.fx-status-signature,.fx-status-finale,.fx-local-status,.fx-foreground-shard,.fx-impact-flash,.fx-call-charge,.show-actor')).toHaveCount(0);
}

test('board build marker matches runtime and stale builds are detected without reload', async ({ page }) => {
  const buildFile=JSON.parse(fs.readFileSync('miniapp-v2/develop/board/board-build.json','utf8'));
  const boardCode=fs.readFileSync('miniapp-v2/develop/board/board.js','utf8');
  const boardCss=fs.readFileSync('miniapp-v2/develop/board/board.css','utf8');
  const indexHtml=fs.readFileSync('miniapp-v2/develop/board/index.html','utf8');
  expect(buildFile.version).toBe('20261216-announcement-schedule-v29');
  expect(boardCode).toContain("const BOARD_BUILD_ID='20261216-announcement-schedule-v29'");
  expect(boardCode).toContain("setInterval(()=>{void checkForBuildUpdate();},BUILD_CHECK_MS)");
  expect(indexHtml).toContain('board.css?v=50');
  expect(boardCss).toContain('background:var(--sign-green-2);');
  expect(boardCss).toContain('box-shadow:0 6px 16px rgba(37,131,86,.32);');
  expect(indexHtml).toContain('board-animations.js?v=44');
  expect(indexHtml).toContain('board-call-voice.js?v=10');
  expect(indexHtml).toContain('board-source-effects.js?v=20');
  expect(indexHtml).toContain('board-effects-runtime.js?v=22');
  expect(indexHtml).toContain('board-character-events.js?v=25');
  expect(indexHtml).toContain('board-idle-events.js?v=18');
  expect(indexHtml).toContain('board-show.js?v=1');
  expect(indexHtml).toContain('board.js?v=51');

  await page.route('**/miniapp-v2/develop/board/board-build.json*', async route => {
    await route.fulfill({status:200,contentType:'application/json',body:'{"version":"future-build"}'});
  });
  await installBoard(page,[payload([])]);
  const result=await page.evaluate(()=>window.ASOBOON_CALL_BOARD_TEST.checkForBuildUpdate({reload:false}));
  expect(result).toMatchObject({changed:true,version:'future-build'});
});

test('numeric CALL 2215 synchronizes full-screen guidance and always-enabled audio', async ({ page }) => {
  test.setTimeout(45000);
  await page.setViewportSize({width:1080,height:1920});
  const h=await installBoard(page,[payload([{number:'2215',state:'waiting',order:1}]),payload([{number:'2215',state:'calling',order:1}])]);
  await expect.poll(()=>page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().ready)).toBe(true);
  await expect(page.locator('#callVoiceToggle')).toHaveCount(0);
  await page.locator('.brand-mark').click();
  await expect.poll(()=>page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().state)).toBe('running');
  expect(await page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().enabled)).toBe(true);
  expect(await page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.numberParts(2215))).toEqual(['2000','200','10','5']);
  await page.evaluate(()=>{window.__ASOBOON_BOARD_TEST_TIMING__=false;window.ASOBOON_BOARD_ANIMATIONS.setLevel(1)});
  h.next();await h.refresh();
  const overlay=page.locator('.fx-special-number.call');
  await expect(overlay.locator('.fx-special-number-value')).toHaveText('2215');
  await expect.poll(()=>page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().started)).toBe(1);
  await expect.poll(()=>overlay.locator('.fx-special-number-value').evaluate(v=>v.getBoundingClientRect().width/innerWidth),{timeout:3000}).toBeGreaterThan(.9);
  const visible=await overlay.evaluate(el=>{
    const g=el.querySelector('.fx-call-group'),v=el.querySelector('.fx-special-number-value'),r=v.getBoundingClientRect();
    return {heading:getComputedStyle(g,'::before').content,guide:getComputedStyle(g,'::after').content,w:r.width/innerWidth,h:r.height/innerHeight};
  });
  expect(visible.heading).toContain('お呼び出し中');
  expect(visible.guide).toContain('スタッフに番号をお伝えください');
  expect(visible.w).toBeGreaterThan(.9);
  expect(visible.h).toBeGreaterThan(.65);
  await expect.poll(()=>page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().completed),{timeout:25000}).toBe(1);
  await expect(overlay).toHaveCount(0,{timeout:5000});
});

test('waiting reception numbers stay in front of fullscreen effects and calling banner shows live numbers', async ({ page }) => {
  await installBoard(page,[payload([
    { number:'A101',state:'waiting',order:1 },
    { number:'A102',state:'calling',order:2 },
  ])]);
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['A101','A102']);
  await expect(page.locator('.route-copy strong')).toContainText('A102');
  const layers=await page.evaluate(()=>{
    const board=document.querySelector('.board');
    const fx=document.createElement('div');
    fx.className='board-fx-overlay-layer';
    board.appendChild(fx);
    const queue=document.querySelector('.queue-shell');
    const z=el=>Number(getComputedStyle(el).zIndex)||0;
    return {queue:z(queue),fx:z(fx),visible:!document.querySelector('#queueGrid').hidden};
  });
  expect(layers.queue).toBeGreaterThan(layers.fx);
  expect(layers.visible).toBe(true);
});

test('fullscreen CALL is above the board only while its number is playing', async ({page}) => {
  test.setTimeout(16000);
  const h=await installBoard(page,[payload([{number:'A101',state:'waiting',order:1}])]);
  await page.evaluate(()=>{
    window.ASOBOON_BOARD_ANIMATIONS.setLevel(2);
    window.__callPromise=window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
      number:'A101',kind:'call',fromStatus:'waiting',toStatus:'calling',
      element:document.querySelector('#queueGrid .queue-card'),
    });
  });
  await expect.poll(()=>page.evaluate(()=>{
    const layer=document.querySelector('#boardFxOverlayLayer');
    const queue=document.querySelector('.queue-shell');
    return Boolean(layer?.classList.contains('call-takeover-active')
      && layer?.querySelector('.fx-special-number.call .fx-special-number-value')?.textContent==='A101'
      && Number(getComputedStyle(layer).zIndex)>Number(getComputedStyle(queue).zIndex));
  }),{timeout:4000}).toBe(true);
  await page.evaluate(()=>window.__callPromise);
  const result=await page.evaluate(()=>{
    const layer=document.querySelector('#boardFxOverlayLayer');
    return{
      active:layer?.classList.contains('call-takeover-active'),
      overlayZ:Number(getComputedStyle(layer).zIndex),
      queueZ:Number(getComputedStyle(document.querySelector('.queue-shell')).zIndex),
      residual:layer?.querySelectorAll('.fx-special-number.call').length,
    };
  });
  expect(result.active).toBe(false);
  expect(result.overlayZ).toBeLessThan(result.queueZ);
  expect(result.residual).toBe(0);
  expect(h.pageErrors).toEqual([]);
});

test('current timed admission round and AirWAIT 0022 share one full-width board in store-wide order',async({page})=>{
  const current=[
    {number:'A101',state:'waiting',order:1,sourceOrder:1},
    {number:'A102',state:'calling',order:2,sourceOrder:4},
  ];
  const dedicated=[
    {number:'G201',state:'waiting',order:1,sourceOrder:2},
    {number:'G202',state:'calling',order:2,sourceOrder:3},
    {number:'G203',state:'done',order:3,sourceOrder:5},
    {number:'G204',state:'hold',order:4,sourceOrder:6},
    {number:'G205',state:'canceled',order:5,sourceOrder:7},
  ];
  const server=await installBoard(page,[
    payload(current,{waitingDedicatedRows:dedicated}),
    payload(current,{waitingDedicatedRows:[
      {number:'G201',state:'done',order:1,sourceOrder:2},
      {number:'G206',state:'waiting',order:2,sourceOrder:3},
    ]}),
  ]);
  await expect(page.locator('.queue-shell')).toHaveCount(1);
  await expect(page.locator('#waitingGrid')).toHaveCount(0);
  await expect(page.locator('.queue-caption span')).toContainText('ご待機者専用を含む');
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['A101','G201','G202','A102','G203','G204']);
  await expect(page.locator('#queueGrid .queue-card.calling .queue-number')).toHaveText(['G202','A102']);
  await expect(page.locator('#queueGrid .queue-card.done .queue-number')).toHaveText('G203');
  await expect(page.locator('#queueGrid .queue-card.hold .queue-number')).toHaveText('G204');
  const layer=await page.evaluate(()=>{
    const fx=document.createElement('div');fx.className='board-fx-overlay-layer';
    document.querySelector('.board').appendChild(fx);
    const z=el=>Number(getComputedStyle(el).zIndex)||0;
    return {queue:z(document.querySelector('.queue-shell')),fx:z(fx)};
  });
  expect(layer.queue).toBeGreaterThan(layer.fx);
  server.next();await server.refresh();
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['A101','G201','G206','A102']);
});

test('merged 0022 receipts have no eight-ticket limit and use the full width',async({page})=>{
  const special=Array.from({length:120},(_,i)=>({
    number:'G'+String(i+1).padStart(4,'0'),state:'waiting',order:i+1,sourceOrder:i+2
  }));
  await installBoard(page,[payload([{number:'A101',state:'calling',order:1,sourceOrder:1}],{waitingDedicatedRows:special})]);
  await expect(page.locator('#queueGrid .queue-card')).toHaveCount(121);
  await expect(page.locator('#queueGrid .queue-number').first()).toHaveText('A101');
  await expect(page.locator('#queueGrid .queue-number').last()).toHaveText('G0120');
  const layout=await page.evaluate(()=>{
    const grid=document.getElementById('queueGrid'),rect=grid.getBoundingClientRect();
    const cards=[...grid.querySelectorAll('.queue-card')];
    return{
      gridWidth:rect.width,
      shellWidth:document.querySelector('.queue-shell').getBoundingClientRect().width,
      overflowing:cards.some(card=>{const b=card.getBoundingClientRect();return b.left<rect.left-1||b.right>rect.right+1||b.top<rect.top-1||b.bottom>rect.bottom+1})
    };
  });
  expect(layout.gridWidth).toBeGreaterThan(layout.shellWidth*.8);
  expect(layout.overflowing).toBe(false);
});

for(const [slot,fixedIso] of [
  ['10:00','2026-09-19T00:30:00.000Z'],
  ['12:30','2026-09-19T03:40:00.000Z'],
  ['15:00','2026-09-19T06:30:00.000Z']
]){
  test('timed '+slot+' automatically selects that slot while always retaining 0022',async({page})=>{
    const daily=[{number:'T'+slot.replace(':',''),state:'waiting',order:1,sourceOrder:2}];
    const special=[{number:'G8888',state:'calling',order:1,sourceOrder:1}];
    await installBoard(page,[payload(daily,{activeKey:slot,waitingDedicatedRows:special})],{fixedIso});
    await expect(page.locator('#slotLabel')).toHaveText(slot);
    await expect(page.locator('#queueGrid .queue-number')).toHaveText(['G8888',daily[0].number]);
  });
}

test('missing independent 0022 feed warns without silently claiming there are no special tickets',async({page})=>{
  const result=payload([{number:'A101',state:'waiting',order:1}]);
  delete result.waitingDedicated;
  await installBoard(page,[result]);
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['A101']);
  await expect(page.locator('#connection')).toContainText('ご待機者専用の取得待機中');
  await expect(page.locator('#waitingGrid')).toHaveCount(0);
});

test('current SPECIAL implementation contains no onomatopoeia and legacy cached words are hard-hidden', async ({ page }) => {
  const animations=fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  const css=fs.readFileSync('miniapp-v2/develop/board/board.css','utf8');
  for(const word of ['ビューン','ドォォン','キキィ','ピタッ','バァァ','バリーン','ガシャン','ガシャーン','ミシ…','呼出！','ご案内！']){
    expect(animations).not.toContain(word);
  }
  expect(animations).not.toContain('function onomatopoeia(');
  expect(css).toContain('.fx-onomatopoeia,');
  expect(css).toContain('display:none!important');

  await installBoard(page,[payload([])]);
  await page.evaluate(() => {
    const legacy=document.createElement('div');
    legacy.className='fx-onomatopoeia giant cancel';
    legacy.textContent='ガシャーン！';
    document.body.appendChild(legacy);
  });
  await expect(page.locator('.fx-onomatopoeia')).toHaveCSS('display','none');
  await expect(page.locator('.fx-onomatopoeia')).toHaveCSS('visibility','hidden');
});

test('CALL keeps the fullscreen signature while Level B uses local generated layers', async ({ page }) => {
  const animations=fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  const css=fs.readFileSync('miniapp-v2/develop/board/board.css','utf8');

  expect(animations).toContain("statusSignature('call'");
  for(const kind of ['guided','hold','cancel']){
    expect(animations).not.toContain(`statusSignature('${kind}'`);
    expect(css).toContain(`.fx-local-status.${kind}`);
  }
  expect(css).toContain('.fx-status-signature.call::before');
  expect(css).toContain('Hard safety guard: only CALL may ever take over the full screen');

  await installBoard(page,[payload([{number:'5991',state:'waiting',order:1}])]);
  await page.evaluate(() => {
    window.__signatureProbe=window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
      number:'5991',fromStatus:'waiting',toStatus:'calling',kind:'call',
      element:document.querySelector('#queueGrid .queue-card')
    });
  });
  await expect.poll(async()=>page.evaluate(()=>Boolean(document.querySelector('.fx-status-signature.call'))),{timeout:2000}).toBe(true);
  const probe=await page.evaluate(()=>{
    const el=document.querySelector('.fx-status-signature.call');
    return {
      text:(el?.textContent||'').trim(),
      childCount:el?.children.length||0,
      ariaHidden:el?.getAttribute('aria-hidden')||''
    };
  });
  expect(probe.text).toBe('');
  expect(probe.childCount).toBe(0);
  expect(probe.ariaHidden).toBe('true');
  await page.evaluate(()=>window.__signatureProbe);
  await expect(page.locator('.fx-status-signature,.fx-local-status')).toHaveCount(0);
});

test('business-day routing covers weekday, special weekday, three-session days and closed days', async ({ page }) => {
  await installBoard(page, [payload([])]);
  const result = await page.evaluate(() => {
    const resolve = window.ASOBOON_CALL_BOARD_TEST.resolveBoardContext;
    const at = iso => new Date(iso);
    return {
      weekday: resolve(at('2026-09-21T01:00:00.000Z'), '平日'),
      specialBeforeSwitch: resolve(at('2026-09-21T03:59:00.000Z'), '平日特定日'),
      specialAfterSwitch: resolve(at('2026-09-21T04:00:00.000Z'), '平日特定日'),
      weekendMorning: resolve(at('2026-09-19T02:59:00.000Z'), '土日祝日'),
      weekendMidday: resolve(at('2026-09-19T03:00:00.000Z'), '土日祝日'),
      weekendAfternoon: resolve(at('2026-09-19T05:30:00.000Z'), '土日祝日'),
      closed: resolve(at('2026-09-22T01:00:00.000Z'), '休館'),
      beforeOpen: resolve(at('2026-09-18T22:59:00.000Z'), '土日祝日'),
      atEight: resolve(at('2026-09-18T23:00:00.000Z'), '土日祝日'),
      weekdayEnded: resolve(at('2026-09-21T08:00:00.000Z'), '平日'),
      weekendEnded: resolve(at('2026-09-19T09:00:00.000Z'), '土日祝日'),
    };
  });

  expect(result.weekday).toMatchObject({ phase:'active', slotKey:'weekday', slotSuffix:'' });
  expect(result.specialBeforeSwitch).toMatchObject({ phase:'active', slotKey:'10:00' });
  expect(result.specialAfterSwitch).toMatchObject({ phase:'active', slotKey:'13:30' });
  expect(result.weekendMorning).toMatchObject({ phase:'active', slotKey:'10:00' });
  expect(result.weekendMidday).toMatchObject({ phase:'active', slotKey:'12:30' });
  expect(result.weekendAfternoon).toMatchObject({ phase:'active', slotKey:'15:00' });
  expect(result.closed).toMatchObject({ phase:'closed', slotKey:'' });
  expect(result.beforeOpen).toMatchObject({ phase:'before', slotKey:'' });
  expect(result.atEight).toMatchObject({ phase:'active', slotKey:'10:00' });
  expect(result.weekdayEnded).toMatchObject({ phase:'ended', slotKey:'' });
  expect(result.weekendEnded).toMatchObject({ phase:'ended', slotKey:'' });
});

test('board backend slot definitions include regular weekday and 13:30 special weekday queues', async () => {
  const worker = fs.readFileSync('miniapp-v2/backend/develop-worker.mjs','utf8');
  expect(worker).toContain("key:'weekday'");
  expect(worker).toContain("'0023','0025'");
  expect(worker).toContain("key:'13:30'");
  expect(worker).toContain("'0037','0038'");
  expect(worker).toContain("getBusinessDayProxy(businessDate, env)");
});

test('initial board snapshot never fires status animations', async ({ page }) => {
  const initial = payload([
    { number: '2501', state: 'calling', order: 1 },
    { number: '2502', state: 'hold', order: 2 },
    { number: '2503', state: 'done', order: 3 },
    { number: '2504', state: 'waiting', order: 4 },
  ]);
  const h = await installBoard(page, [initial]);

  await expect(page.locator('#queueGrid .queue-card')).toHaveCount(4);
  const d = await diagnostics(page);
  expect(d.played).toBe(0);
  expect(d.baselines).toBe(1);
  expect(h.pageErrors).toEqual([]);
});

test('board caption stays simple while calling state is expressed by cards and motion', async ({ page }) => {
  const h = await installBoard(page, [
    payload([{ number: '2551', state: 'calling', order: 1 }]),
    payload([{ number: '2551', state: 'canceled', order: 1 }]),
    payload([], { businessType: '休館' }),
  ]);

  await expect(page.locator('#liveCaption')).toHaveText('呼出状況');
  h.next();
  await h.refresh();
  await expect(page.locator('#liveCaption')).toHaveText('呼出状況');
  await expect(page.locator('#queueGrid .queue-card')).toHaveCount(0);

  h.next();
  await h.refresh();
  await expect(page.locator('#liveCaption')).toHaveText('呼出状況');
  await expect(page.locator('#emptyTitle')).toHaveText('本日は休館日です');
});

test('temporary API failure preserves readable data and automatically recovers', async ({ page }) => {
  const first = payload([{ number: '2581', state: 'calling', order: 1 }]);
  const recovered = payload([
    { number: '2581', state: 'done', order: 1 },
    { number: '2582', state: 'calling', order: 2 },
  ]);
  const h = await installBoard(page, [first, { ok:false, error:'TEST_OFFLINE' }, recovered]);

  h.next();
  await h.refresh();
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['2581']);
  await expect(page.locator('#connection')).toContainText('更新待機中');
  await expect(page.locator('#liveCaption')).toHaveText('呼出状況');

  h.next();
  await h.refresh();
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['2581','2582']);
  await expect(page.locator('#connection')).toContainText('10秒ごとに自動更新');
  await expect(page.locator('#liveCaption')).toHaveText('呼出状況');
  expect(h.pageErrors).toEqual([]);
});

test('weekend holiday board uses 5-second refresh only in the three requested windows', async ({ page }) => {
  await installBoard(page,[payload([])]);
  const values=await page.evaluate(()=>{
    const T=window.ASOBOON_CALL_BOARD_TEST;
    const ms=iso=>T.refreshIntervalMs(new Date(iso),'土日祝日');
    return{
      before1:ms('2026-10-11T00:54:59.000Z'), // 09:54:59 JST
      start1:ms('2026-10-11T00:55:00.000Z'),  // 09:55:00
      end1Before:ms('2026-10-11T01:24:59.000Z'), // 10:24:59
      end1:ms('2026-10-11T01:25:00.000Z'), // 10:25:00
      start2:ms('2026-10-11T03:25:00.000Z'), // 12:25:00
      end2:ms('2026-10-11T03:55:00.000Z'), // 12:55:00
      start3:ms('2026-10-11T05:50:00.000Z'), // 14:50:00
      end3Before:ms('2026-10-11T06:19:59.000Z'), // 15:19:59
      end3:ms('2026-10-11T06:20:00.000Z'), // 15:20:00
      weekday:T.refreshIntervalMs(new Date('2026-10-12T00:55:00.000Z'),'平日'),
      specialWeekday:T.refreshIntervalMs(new Date('2026-10-12T00:55:00.000Z'),'平日特定日'),
      alias:T.refreshIntervalMs(new Date('2026-10-11T00:55:00.000Z'),'土日祝'),
      aliasCanonical:T.canonicalBusinessType('土日祝'),
      aliasSlot:T.resolveBoardContext(new Date('2026-10-11T00:55:00.000Z'),'土日祝').slotKey,
    };
  });
  expect(values).toEqual({
    before1:10000,start1:5000,end1Before:5000,end1:10000,
    start2:5000,end2:10000,start3:5000,end3Before:5000,end3:10000,
    weekday:10000,specialWeekday:10000,alias:5000,
    aliasCanonical:'土日祝日',aliasSlot:'10:00',
  });
});

test('weekend holiday scheduler lands exactly on a fast-refresh boundary', async ({ page }) => {
  await installBoard(page,[payload([])]);
  const values=await page.evaluate(()=>{
    const T=window.ASOBOON_CALL_BOARD_TEST;
    return{
      intoMorning:T.nextRefreshDelayMs(new Date('2026-10-11T00:54:57.000Z'),'土日祝日'),
      outMorning:T.nextRefreshDelayMs(new Date('2026-10-11T01:24:58.000Z'),'土日祝日'),
      normal:T.nextRefreshDelayMs(new Date('2026-10-11T02:00:00.000Z'),'土日祝日'),
    };
  });
  expect(values.intoMorning).toBe(3000);
  expect(values.outMorning).toBe(2000);
  expect(values.normal).toBe(10000);
});

test('poll scheduler remains start-to-start instead of waiting for fetch completion', async () => {
  const boardCode=fs.readFileSync('miniapp-v2/develop/board/board.js','utf8');
  const scheduleStart=boardCode.indexOf('function schedule(){');
  const scheduleEnd=boardCode.indexOf("window.addEventListener('resize'",scheduleStart);
  const body=boardCode.slice(scheduleStart,scheduleEnd);
  expect(body).toContain('state.timer=setTimeout(()=>{');
  expect(body.indexOf('schedule();')).toBeGreaterThan(-1);
  expect(body.indexOf('void fetchBoard();')).toBeGreaterThan(body.indexOf('schedule();'));
  expect(body).not.toContain('await fetchBoard()');
});

test('connection label reports 5-second auto refresh during a weekend fast window', async ({ page }) => {
  await installBoard(page,[payload([],{businessDate:'2026-10-11'})],{fixedIso:'2026-10-11T00:55:00.000Z'});
  await expect(page.locator('#connection')).toContainText('5秒ごとに自動更新');
});

test('stale board payload remains visible with a clear update-waiting warning', async ({ page }) => {
  const stale = {
    ...payload([{ number:'2591', state:'calling', order:1 }]),
    stale:true,
    staleAgeMs:45000,
    cacheSource:'snapshot-stale',
  };
  await installBoard(page, [stale]);
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['2591']);
  await expect(page.locator('#connection')).toContainText('前回の状況を表示中');
  await expect(page.locator('#emptyTitle')).not.toHaveText('呼出状況を確認しています');
});

test('first-load API failure restores same-day browser snapshot instead of freezing on checking screen', async ({ page }) => {
  const cached = payload([
    { number:'2592', state:'waiting', order:1 },
    { number:'2593', state:'calling', order:2 },
  ]);
  await installBoard(page, [{ ok:false, error:'AIRWAIT_BOARD_TIMEOUT' }], { cachedPayload:cached });
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['2592','2593']);
  await expect(page.locator('#connection')).toContainText('前回の状況を表示中');
  await expect(page.locator('#emptyTitle')).not.toHaveText('呼出状況を確認しています');
  const config=await page.evaluate(() => ({
    timeout:window.ASOBOON_CALL_BOARD_TEST.REQUEST_TIMEOUT_MS,
    cacheAge:window.ASOBOON_CALL_BOARD_TEST.BOARD_CACHE_MAX_AGE_MS,
  }));
  expect(config.timeout).toBe(20000);
  expect(config.cacheAge).toBe(180000);
});

test('board backend uses AirWAIT last-update gating and persistent stale fallback', async () => {
  const worker=fs.readFileSync('miniapp-v2/backend/develop-worker.mjs','utf8');
  expect(worker).toContain('AIR_LAST_UPDATE');
  expect(worker).toContain('fetchAirwaitLastUpdate');
  expect(worker).toContain('readBoardSnapshotD1');
  expect(worker).toContain('writeBoardSnapshotD1');
  expect(worker).toContain('BOARD_SNAPSHOT_STALE_FALLBACK_MS = 3 * 60 * 1000');
  expect(worker).toContain('BOARD_PAGE_CONCURRENCY = 4');
  const start=worker.indexOf('async function getBoardStatus(env)');
  const end=worker.indexOf('function boardSlotKey',start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const boardBlock=worker.slice(start,end);
  expect(boardBlock).toContain('getBoardRows(env,businessDate,businessType)');
  expect(boardBlock).not.toContain('fetchAllReservationsForReconcile(env)');
  const workflow=fs.readFileSync('.github/workflows/deploy-miniapp-v2-develop-gateway.yml','utf8');
  expect(workflow).toContain('Verify live boardStatus read path');
  expect(workflow).toContain('action=boardStatus');
  expect(workflow).toContain('curl --max-time 20');
});

test('240 receptions fit a 1080x1920 portrait board without scrolling or overlap', async ({ page }) => {
  await page.setViewportSize({ width:1080, height:1920 });
  const rows = Array.from({ length:240 }, (_,i) => ({
    number:String(3001+i),
    state:i===119?'calling':i%17===0?'hold':i%11===0?'done':'waiting',
    order:i+1,
  }));
  await installBoard(page, [payload(rows)]);
  await expect(page.locator('#queueGrid .queue-card')).toHaveCount(240);
  await expect(page.locator('#boardDiagnostics')).toBeHidden();
  const layout = await page.evaluate(() => {
    const grid=document.getElementById('queueGrid'),box=grid.getBoundingClientRect();
    const cards=[...grid.querySelectorAll('.queue-card')];
    return {
      bodyScroll:document.documentElement.scrollHeight>innerHeight||document.documentElement.scrollWidth>innerWidth,
      minFont:Math.min(...cards.map(x=>parseFloat(getComputedStyle(x.querySelector('.queue-number')).fontSize))),
      outside:cards.filter(x=>{const r=x.getBoundingClientRect();return r.left<box.left-1||r.right>box.right+1||r.top<box.top-1||r.bottom>box.bottom+1}).length,
      overlap:cards.some((x,i)=>{const a=x.getBoundingClientRect(),b=cards[i+1]?.getBoundingClientRect();return b&&a.top===b.top&&a.right>b.left+1}),
    };
  });
  expect(layout.bodyScroll).toBe(false);
  expect(layout.minFont).toBeGreaterThanOrEqual(12);
  expect(layout.outside).toBe(0);
  expect(layout.overlap).toBe(false);
  await expect(page.locator('#liveCaption')).toHaveText('呼出状況');
});

test('call, guided, hold and cancel transitions fire only for the changed number', async ({ page }) => {
  const states = [
    payload([
      { number: '2501', state: 'waiting', order: 1 },
      { number: '2502', state: 'calling', order: 2 },
      { number: '2503', state: 'hold', order: 3 },
      { number: '2504', state: 'waiting', order: 4 },
    ]),
    payload([
      { number: '2501', state: 'calling', order: 1 },
      { number: '2502', state: 'calling', order: 2 },
      { number: '2503', state: 'hold', order: 3 },
      { number: '2504', state: 'waiting', order: 4 },
    ]),
    payload([
      { number: '2501', state: 'done', order: 1 },
      { number: '2502', state: 'calling', order: 2 },
      { number: '2503', state: 'hold', order: 3 },
      { number: '2504', state: 'waiting', order: 4 },
    ]),
    payload([
      { number: '2501', state: 'done', order: 1 },
      { number: '2502', state: 'calling', order: 2 },
      { number: '2503', state: 'hold', order: 3 },
      { number: '2504', state: 'hold', order: 4 },
    ]),
    payload([
      { number: '2501', state: 'done', order: 1 },
      { number: '2502', state: 'calling', order: 2 },
      { number: '2503', state: 'canceled', order: 3 },
      { number: '2504', state: 'hold', order: 4 },
    ]),
  ];
  const h = await installBoard(page, states);

  for (const [number, kind] of [['2501', 'call'], ['2501', 'guided'], ['2504', 'hold'], ['2503', 'cancel']]) {
    h.next();
    await h.refresh();
    await expect.poll(async () => {
      const d = await diagnostics(page);
      return d.history.some(x => x.number === number && x.kind === kind);
    }, { timeout: 2500 }).toBe(true);
    await waitForFxIdle(page);
  }

  const d = await diagnostics(page);
  expect(d.history.map(x => [x.number, x.kind])).toEqual([
    ['2501', 'call'],
    ['2501', 'guided'],
    ['2504', 'hold'],
    ['2503', 'cancel'],
  ]);
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['2501', '2502', '2504']);
  expect(h.pageErrors).toEqual([]);
});

test('multiple changes update data immediately while effects are safely queued', async ({ page }) => {
  const h = await installBoard(page, [
    payload([
      { number: '3001', state: 'waiting', order: 1 },
      { number: '3002', state: 'waiting', order: 2 },
      { number: '3003', state: 'waiting', order: 3 },
      { number: '3004', state: 'waiting', order: 4 },
    ]),
    payload([
      { number: '3001', state: 'calling', order: 1 },
      { number: '3002', state: 'hold', order: 2 },
      { number: '3003', state: 'canceled', order: 3 },
      { number: '3004', state: 'done', order: 4 },
    ]),
  ]);

  h.next();
  await h.refresh();

  // The current data is rendered before the entertainment layer finishes.
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['3001', '3002', '3004']);
  await expect(page.locator('#queueGrid .queue-card').nth(0)).toHaveClass(/calling/);
  await expect(page.locator('#queueGrid .queue-card').nth(1)).toHaveClass(/hold/);
  await expect(page.locator('#queueGrid .queue-card').nth(2)).toHaveClass(/done/);

  // CALL consumes the dominant budget. CANCEL still fits; HOLD would cross 9s,
  // so HOLD and every remaining lower-priority Level B effect are intentionally skipped.
  await expect.poll(async () => (await diagnostics(page)).history.length, { timeout: 3500 }).toBe(2);
  await waitForFxIdle(page);
  const d = await diagnostics(page);
  expect(d.history.map(x => x.kind)).toEqual(['call', 'cancel']);
  expect(d.skippedLevelB).toBeGreaterThanOrEqual(2);
  expect(d.budgetClosedBatches).toBeGreaterThanOrEqual(1);
  expect(d.running).toBe(0);
  expect(d.activeFx).toBe(0);
  expect(h.pageErrors).toEqual([]);
});

test('reload with existing calling or hold states stays quiet', async ({ page }) => {
  const current = payload([
    { number: '4101', state: 'calling', order: 1 },
    { number: '4102', state: 'hold', order: 2 },
    { number: '4103', state: 'done', order: 3 },
  ]);
  await installBoard(page, [current]);
  expect((await diagnostics(page)).played).toBe(0);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => Boolean(window.ASOBOON_BOARD_ANIMATIONS))).toBe(true);
  expect((await diagnostics(page)).played).toBe(0);
});

test('reduced motion keeps transitions readable and disables screen shake', async ({ page }) => {
  const h = await installBoard(page, [
    payload([{ number: '5101', state: 'waiting', order: 1 }]),
    payload([{ number: '5101', state: 'calling', order: 1 }]),
  ], { reducedMotion: true });

  h.next();
  await h.refresh();
  await expect.poll(async () => (await diagnostics(page)).played).toBe(1);
  await waitForFxIdle(page);

  const d = await diagnostics(page);
  expect(d.reduced).toBe(true);
  expect(d.effectiveLevel).toBe(1);
  expect(d.screenShakes).toBe(0);
  await expect(page.locator('#queueGrid .queue-card.calling .queue-number')).toHaveText('5101');
  expect(h.pageErrors).toEqual([]);
});

test('CALL is fullscreen one ticket at a time while Level B keeps its 9-second budget', async ({ page }) => {
  const current = payload([{ number: '5901', state: 'waiting', order: 1 }]);
  await installBoard(page, [current]);

  const d = await diagnostics(page);
  expect(d.statusTimingMode).toBe('wall-clock');
  expect(d.callStableTimeline).toBe('linear-keyframes');
  expect(d.callAnticipationMs).toBe(400);
  expect(d.callPresentation).toBe('sequential-single');
  expect(d.maxFullscreenCallNumbers).toBe(1);
  expect(d.maxSpecialDurationMs).toBe(5800);
  expect(d.maxReducedSpecialDurationMs).toBe(4600);
  expect(d.fullScreenStatusCount).toBe(1);
  expect(d.localStatusCount).toBe(3);
  expect(d.statusAssetPolicy).toBe('generated-only');
  expect(d.statusWebpAssets).toBe(false);
  expect(d.queueLimit).toBeGreaterThanOrEqual(32);
  expect(d.maxLevelBBatch).toBe(8);
  expect(d.statusBatchBudgetMs).toBe(9000);
  expect(d.maxEstimatedStatusRuntimeMs).toBe(5800);

  const status = fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  const css = fs.readFileSync('miniapp-v2/develop/board/board.css','utf8');
  expect(status).toContain("high:Object.freeze({total:5800,stable:3600})");
  expect(status).toContain("low:Object.freeze({total:4600,stable:3500})");
  expect(status).toContain('const MAX_FULLSCREEN_CALL_NUMBERS=1');
  expect(status).toContain('for(const call of calls)');
  expect(css).toContain('.fx-call-group');
  expect(css).toContain('.fx-local-status');
});

test('CALL timing has one canonical single-ticket HIGH and LOW table', async () => {
  const code=fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  expect(code).toContain('const CALL_TIMING=Object.freeze');
  expect(code).not.toContain('CALL_GROUP_TIMING');
  expect(code).toContain("maxSpecialDurationMs:CALL_TIMING.high.total");
  expect(code).toContain("maxReducedSpecialDurationMs:CALL_TIMING.low.total");
  expect(code).toContain("callPresentation:'sequential-single'");
  expect(code).toContain("maxFullscreenCallNumbers:MAX_FULLSCREEN_CALL_NUMBERS");
  expect(code).toContain("fullScreenStatusCount:1");
  expect(code).toContain("localStatusCount:3");
  expect(code).toContain("statusWebpAssets:false");
  expect(code).toContain("const CALL_BEATS=Object.freeze");
  expect(code).toContain("const CALL_MIN_FIT_X=.70");
  expect(code).toContain("function callTimeline(");
  const runtime=fs.readFileSync('miniapp-v2/develop/board/board-effects-runtime.js','utf8');
  const show=fs.readFileSync('miniapp-v2/develop/board/board-show.js','utf8');
  const css=fs.readFileSync('miniapp-v2/develop/board/board.css','utf8');
  expect(runtime).toContain('releaseAnimation');
  expect(show).toContain("version:diag.version");
  expect(show).toContain("const GAGS=");
  expect(css).toContain('/* Hard safety guard: only CALL may ever take over the full screen. */');
  expect(css).not.toContain('.fx-wide-status{');
});

test('animation controls support OFF through level 3 and rare effects toggle', async ({ page }) => {
  const h = await installBoard(page, [
    payload([{ number: '6101', state: 'waiting', order: 1 }]),
    payload([{ number: '6101', state: 'calling', order: 1 }]),
  ]);
  await page.evaluate(() => {
    window.ASOBOON_BOARD_ANIMATIONS.setLevel(0);
    window.ASOBOON_BOARD_ANIMATIONS.setRareEnabled(false);
  });
  h.next();
  await h.refresh();
  await expect(page.locator('#queueGrid .queue-card.calling')).toHaveCount(1);
  expect((await diagnostics(page)).played).toBe(0);

  const values = await page.evaluate(() => {
    const fx = window.ASOBOON_BOARD_ANIMATIONS;
    return [fx.setLevel(1), fx.setLevel(2), fx.setLevel(3), fx.setRareEnabled(true), fx.getLevel(), fx.isRareEnabled()];
  });
  expect(values).toEqual([1, 2, 3, true, 3, true]);
});


test('idle entertainment catalog has at least 60 non-reward events', async ({ page }) => {
  const current = payload([
    { number: '7001', state: 'waiting', order: 1 },
    { number: '7002', state: 'waiting', order: 2 },
  ]);
  await installBoard(page, [current]);
  const catalog = await page.evaluate(() => window.ASOBOON_BOARD_IDLE_EVENTS.events.map(e => ({ id: e.id, tier: e.tier })));
  expect(catalog.length).toBeGreaterThanOrEqual(60);
  expect(new Set(catalog.map(x => x.id)).size).toBe(catalog.length);
  for (const item of catalog) expect(['small','medium','large','rare']).toContain(item.tier);
  const text = JSON.stringify(catalog).toUpperCase();
  for (const banned of ['JACKPOT','BONUS','COIN','SCORE','GACHA']) expect(text).not.toContain(banned);
});


test('fullscreen world audit covers every current idle event individually', async ({ page }) => {
  const current = payload([{ number: '7010', state: 'waiting', order: 1 }]);
  await installBoard(page, [current]);

  const result = await page.evaluate(() => {
    const fx = window.ASOBOON_BOARD_EFFECTS;
    const idle = window.ASOBOON_BOARD_IDLE_EVENTS;
    const world = window.ASOBOON_BOARD_WORLD;
    fx.setSlowdown(2.5,{persistValue:false});
    const audit = idle.audit();
    const worldDiag = world.diagnostics(idle.events);
    const idleDiag = idle.getDiagnostics();
    const statusDiag = window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics();
    fx.setSlowdown(0.05,{persistValue:false});
    return { audit, worldDiag, idleDiag, statusDiag };
  });

  expect(result.audit).toHaveLength(63);
  expect(new Set(result.audit.map(x => x.id)).size).toBe(63);
  expect(new Set(result.audit.map(x => x.signature)).size).toBe(63);
  for (const row of result.audit) {
    expect(row.anticipation).toBe(true);
    expect(row.action).toBe(true);
    expect(row.climax).toBe(true);
    expect(row.afterglow).toBe(true);
    expect(row.fullScreen).toBe(true);
    expect(row.slowdown).toBe(true);
    expect(row.cleanup).toBe(true);
    expect(row.resident).toBeTruthy();
    expect(row.gag).toBeTruthy();
    expect(row.story.length).toBeGreaterThan(3);
    expect(row.revisedAtCurrentSlowdownMs).toBeGreaterThanOrEqual(3000);
    expect(row.revisedAtCurrentSlowdownMs).toBeLessThanOrEqual(6000);
  }

  expect(result.worldDiag.residentCount).toBe(6);
  expect(result.worldDiag.directiveCount).toBe(63);
  expect(result.worldDiag.unmappedGags).toEqual([]);
  expect(result.worldDiag.fullScreenCount).toBe(63);
  expect(result.worldDiag.slowdownCount).toBe(63);
  expect(result.worldDiag.cleanupCount).toBe(63);
  expect(result.worldDiag.emotionCounts).toEqual({
    'かわいい': 7,
    '謎': 13,
    '笑い': 22,
    'ド派手': 18,
    '完全予想外': 3,
  });
  expect(Object.keys(result.worldDiag.storyArcs)).toEqual(expect.arrayContaining(['orb','star','square','eye']));
  expect(result.statusDiag.statusAnimationsChecked).toBe(4);
  expect(result.statusDiag.fullScreenStatusCount).toBe(1);
  expect(result.statusDiag.localStatusCount).toBe(3);
  expect(result.statusDiag.statusWebpAssets).toBe(false);
  expect(result.statusDiag.slowdownCoverage).toBe(4);
  expect(result.idleDiag.auditCount).toBe(63);
  expect(result.idleDiag.fullScreenCount).toBe(63);
  expect(result.idleDiag.slowdownCoverage).toBe(63);
  expect(result.idleDiag.cleanupCoverage).toBe(63);
});

test('all 63 idle events actually play and fully clean up without touching ticket data', async ({ page }) => {
  test.setTimeout(30000);
  const current = payload([
    { number: '7021', state: 'waiting', order: 1 },
    { number: '7022', state: 'calling', order: 2 },
    { number: '7023', state: 'hold', order: 3 },
  ]);
  const h = await installBoard(page, [current]);

  const ids = await page.evaluate(() => window.ASOBOON_BOARD_IDLE_EVENTS.events.map(x => x.id));
  expect(ids).toHaveLength(63);

  await page.evaluate(() => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.02,{persistValue:false});
    window.ASOBOON_BOARD_IDLE_EVENTS.setConfig({
      ANIMATION_LEVEL: 3,
      IDLE_POST_COOLDOWN_MIN_MS: 0,
      IDLE_POST_COOLDOWN_MAX_MS: 0,
    });
  });

  for (const id of ids) {
    const result = await page.evaluate(async eventId => {
      const idle = window.ASOBOON_BOARD_IDLE_EVENTS;
      const fx = window.ASOBOON_BOARD_EFFECTS;
      fx.resetPerformanceBaseline();
      await idle.playEventForTest(eventId);
      const runtime = fx.diagnostics();
      const diag = idle.getDiagnostics();
      return {
        id: eventId,
        runtimeScopes: runtime.activeScopes,
        domDeltaPeak: runtime.domDeltaPeak,
        sharedCanvasCount: runtime.sharedCanvasCount,
        maxCanvasJobs: runtime.maxCanvasJobs,
        maxFrameTasks: runtime.maxFrameTasks,
        idleAnimations: diag.activeAnimations,
        idleTimers: diag.activeTimers,
        idleRunning: diag.running,
        tempIdleNodes: document.querySelectorAll('#boardIdleLayer > *, .board-fx-back-layer > *, .board-fx-front-layer > *').length,
        numbers: [...document.querySelectorAll('#queueGrid .queue-number')].map(x => x.textContent.trim()),
      };
    }, id);

    expect(result.runtimeScopes, id).toBe(0);
    expect(result.domDeltaPeak, id).toBeLessThanOrEqual(20);
    expect(result.sharedCanvasCount, id).toBeLessThanOrEqual(1);
    expect(result.maxCanvasJobs, id).toBeLessThanOrEqual(1);
    expect(result.maxFrameTasks, id).toBeLessThanOrEqual(1);
    expect(result.idleAnimations, id).toBe(0);
    expect(result.idleTimers, id).toBe(0);
    expect(result.idleRunning, id).toBe(false);
    expect(result.tempIdleNodes, id).toBe(0);
    expect(result.numbers, id).toEqual(['7021','7022','7023']);
  }

  expect(h.pageErrors).toEqual([]);
});

test('animation architecture has one RAF owner and one Canvas owner', async () => {
  const runtime = fs.readFileSync('miniapp-v2/develop/board/board-effects-runtime.js','utf8');
  const idle = fs.readFileSync('miniapp-v2/develop/board/board-idle-events.js','utf8');
  const status = fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  const world = fs.readFileSync('miniapp-v2/develop/board/board-world.js','utf8');

  expect((runtime.match(/requestAnimationFrame\(/g)||[]).length).toBe(1);
  expect((runtime.match(/createElement\(['"]canvas['"]\)/g)||[]).length).toBe(1);
  expect(idle).not.toContain('requestAnimationFrame(');
  expect(status).not.toContain('requestAnimationFrame(');
  expect(world).not.toContain('requestAnimationFrame(');
  expect(idle).not.toMatch(/createElement\(['"]canvas['"]\)/);
  expect(status).not.toMatch(/createElement\(['"]canvas['"]\)/);
  expect(world).not.toMatch(/createElement\(['"]canvas['"]\)/);
});

test('global slowdown runtime defaults to 2.5 and controls CSS timing variables', async ({ page }) => {
  const current = payload([{ number: '7011', state: 'waiting', order: 1 }]);
  await installBoard(page, [current]);
  const values = await page.evaluate(() => {
    const fx = window.ASOBOON_BOARD_EFFECTS;
    fx.setSlowdown(2.5,{persistValue:false});
    const style = getComputedStyle(document.documentElement);
    return {
      defaultSlowdown: fx.DEFAULT_SLOWDOWN,
      slowdown: fx.getSlowdown(),
      normal: style.getPropertyValue('--board-transition-normal').trim(),
    };
  });
  expect(values.defaultSlowdown).toBe(2.5);
  expect(values.slowdown).toBe(2.5);
  expect(values.normal).toBe('450ms');
  await page.evaluate(() => window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.05,{persistValue:false}));
});


test('quality AUTO and LOW fallback keep giant scale while removing expensive decoration', async ({ page }) => {
  const current = payload([{ number: '7030', state: 'waiting', order: 1 }]);
  await installBoard(page, [current]);

  const values = await page.evaluate(() => {
    const fx = window.ASOBOON_BOARD_EFFECTS;
    const probe = document.createElement('div');
    probe.className = 'world-resident resident-ball';
    document.body.appendChild(probe);

    fx.setQuality('HIGH',{persistValue:false});
    const high = getComputedStyle(probe);
    const highWidth = high.width;
    const highFilter = high.filter;

    fx.setQuality('LOW',{persistValue:false});
    const low = getComputedStyle(probe);
    const lowWidth = low.width;
    const lowFilter = low.filter;
    const lowShadow = low.boxShadow;

    fx.setQuality('AUTO',{persistValue:false});
    probe.remove();
    return {
      lowSpecFallback: fx.LOW_SPEC_FALLBACK,
      mode: fx.getQuality(),
      highWidth,
      lowWidth,
      highFilter,
      lowFilter,
      lowShadow,
    };
  });

  expect(values.lowSpecFallback).toBe(true);
  expect(values.mode).toBe('AUTO');
  expect(values.lowWidth).toBe(values.highWidth);
  expect(values.lowFilter).toBe('none');
  expect(values.lowShadow).toBe('none');
});

test('shared animation engine stays bounded under 6x CPU throttling', async ({ page }) => {
  test.setTimeout(30000);
  const current = payload([
    { number: '7040', state: 'waiting', order: 1 },
    { number: '7041', state: 'calling', order: 2 },
    { number: '7042', state: 'hold', order: 3 },
  ]);
  const h = await installBoard(page, [current]);
  const client = await page.context().newCDPSession(page);

  await client.send('Performance.enable');
  await client.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const beforeRaw = await client.send('Performance.getMetrics');

  const runtime = await page.evaluate(async () => {
    const fx = window.ASOBOON_BOARD_EFFECTS;
    const idle = window.ASOBOON_BOARD_IDLE_EVENTS;
    fx.setQuality('AUTO',{persistValue:false});
    fx.setSlowdown(0.2,{persistValue:false});
    fx.resetPerformanceBaseline();

    await idle.playEventForTest('confetti-glitter');
    await idle.playEventForTest('orbit-star');

    return fx.diagnostics();
  });

  const afterRaw = await client.send('Performance.getMetrics');
  await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const metrics = rows => Object.fromEntries(rows.metrics.map(x => [x.name, x.value]));
  const before = metrics(beforeRaw);
  const after = metrics(afterRaw);

  expect(runtime.sharedCanvasCount).toBe(1);
  expect(runtime.rafLoopCount).toBeLessThanOrEqual(1);
  expect(runtime.maxCanvasJobs).toBeLessThanOrEqual(1);
  expect(runtime.maxFrameTasks).toBeLessThanOrEqual(1);
  expect(runtime.domDeltaPeak).toBeLessThanOrEqual(20);
  expect(runtime.activeScopes).toBe(0);
  expect(runtime.frameTasks).toBe(0);
  expect(runtime.canvasJobs).toBe(0);
  expect(runtime.activeTimers).toBe(0);
  expect(h.pageErrors).toEqual([]);

  expect(after.JSHeapUsedSize).toBeGreaterThan(0);
  expect(after.LayoutCount - before.LayoutCount).toBeLessThan(160);
  expect(after.RecalcStyleCount - before.RecalcStyleCount).toBeLessThan(220);
  expect(after.TaskDuration - before.TaskDuration).toBeLessThan(12);

  console.log('BOARD_PERF_6X_CPU', {
    effectiveQuality: runtime.effectiveQuality,
    fps: runtime.fps,
    frameMs: runtime.frameMs,
    domDeltaPeak: runtime.domDeltaPeak,
    maxCanvasJobs: runtime.maxCanvasJobs,
    maxFrameTasks: runtime.maxFrameTasks,
    layoutDelta: after.LayoutCount - before.LayoutCount,
    styleDelta: after.RecalcStyleCount - before.RecalcStyleCount,
    taskDurationDelta: after.TaskDuration - before.TaskDuration,
    heapDelta: after.JSHeapUsedSize - before.JSHeapUsedSize,
  });
});

test('CALL GUIDED HOLD and CANCEL stay bounded under 6x CPU throttling with a true foreground overlay', async ({ page }) => {
  test.setTimeout(30000);
  const h = await installBoard(page, [payload([
    { number:'7050', state:'waiting', order:1 },
    { number:'7051', state:'waiting', order:2 },
  ])]);
  const client = await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  await client.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const beforeRaw = await client.send('Performance.getMetrics');

  const result = await page.evaluate(async () => {
    const fx=window.ASOBOON_BOARD_EFFECTS;
    const anim=window.ASOBOON_BOARD_ANIMATIONS;
    const card=document.querySelector('#queueGrid .queue-card');
    fx.setQuality('LOW',{persistValue:false});
    fx.setSlowdown(0.06,{persistValue:false});
    fx.resetPerformanceBaseline();

    for(const kind of ['call','guided','hold','cancel']){
      await anim.playStatusAnimation({
        number:'7050',
        kind,
        fromStatus:'waiting',
        toStatus:kind==='call'?'calling':kind==='guided'?'done':kind==='hold'?'hold':'canceled',
        element:card,
      });
    }

    const overlay=fx.getLayer('overlay');
    const front=fx.getLayer('front');
    return{
      runtime:fx.diagnostics(),
      overlayZ:Number(getComputedStyle(overlay).zIndex)||0,
      frontZ:Number(getComputedStyle(front).zIndex)||0,
      tempNodes:document.querySelectorAll('.fx-special-number,.fx-pachinko-burst,.fx-onomatopoeia,.fx-foreground-shard,.fx-impact-flash,.fx-card-ghost,.fx-local-status,.pc-sprite').length,
      numbers:[...document.querySelectorAll('#queueGrid .queue-number')].map(x=>x.textContent.trim()),
    };
  });

  const afterRaw = await client.send('Performance.getMetrics');
  await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const metrics = rows => Object.fromEntries(rows.metrics.map(x => [x.name, x.value]));
  const before=metrics(beforeRaw),after=metrics(afterRaw);

  expect(result.overlayZ).toBeGreaterThan(result.frontZ);
  expect(result.runtime.sharedCanvasCount).toBeLessThanOrEqual(1);
  expect(result.runtime.rafLoopCount).toBeLessThanOrEqual(1);
  expect(result.runtime.maxCanvasJobs).toBeLessThanOrEqual(1);
  expect(result.runtime.maxFrameTasks).toBeLessThanOrEqual(1);
  expect(result.runtime.domDeltaPeak).toBeLessThanOrEqual(30);
  expect(result.runtime.activeScopes).toBe(0);
  expect(result.runtime.frameTasks).toBe(0);
  expect(result.runtime.canvasJobs).toBe(0);
  expect(result.runtime.activeTimers).toBe(0);
  expect(result.tempNodes).toBe(0);
  expect(result.numbers).toEqual(['7050','7051']);
  expect(after.LayoutCount-before.LayoutCount).toBeLessThan(260);
  expect(after.RecalcStyleCount-before.RecalcStyleCount).toBeLessThan(360);
  expect(after.TaskDuration-before.TaskDuration).toBeLessThan(18);
  expect(h.pageErrors).toEqual([]);

  console.log('BOARD_SPECIAL_PERF_6X_CPU',{
    effectiveQuality:result.runtime.effectiveQuality,
    fps:result.runtime.fps,
    frameMs:result.runtime.frameMs,
    domDeltaPeak:result.runtime.domDeltaPeak,
    maxCanvasJobs:result.runtime.maxCanvasJobs,
    overlayZ:result.overlayZ,
    frontZ:result.frontZ,
    layoutDelta:after.LayoutCount-before.LayoutCount,
    styleDelta:after.RecalcStyleCount-before.RecalcStyleCount,
    taskDurationDelta:after.TaskDuration-before.TaskDuration,
    heapDelta:after.JSHeapUsedSize-before.JSHeapUsedSize,
  });
});

test.skip('new-source effects stay quiet on load and only run when the show story reaches an FX beat', async ({ page }) => {
  const current = payload([
    { number: '7101', state: 'waiting', order: 1 },
    { number: '7102', state: 'waiting', order: 2 },
  ]);
  const h = await installBoard(page, [current, current]);
  expect((await sourceFxDiagnostics(page)).played).toBe(0);

  await page.evaluate(() => {
    const director=window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR;
    director.resetForTest();
    director.setConfig({
      REAL_CHANGE_COOLDOWN_MS:0,
      CHARACTER_FORCE_AFTER_MS:999999,
      QUIET_BEAT_MS:0,
      INITIAL_SHOW_DELAY_MS:0,
    });
    director.setShowForTest('BALL_CHAOS',0);
  });
  await h.refresh();
  expect((await sourceFxDiagnostics(page)).played).toBe(0);
  const afterQuiet=await page.evaluate(()=>window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.getDiagnostics());
  expect(afterQuiet.quietBeats).toBeGreaterThanOrEqual(1);

  await page.evaluate(() => window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.setShowForTest('BALL_CHAOS',2));
  await h.refresh();
  await expect.poll(async () => (await sourceFxDiagnostics(page)).played, { timeout: 3000 }).toBe(1);
  await expect.poll(async () => (await sourceFxDiagnostics(page)).running, { timeout: 5000 }).toBe(false);
  await expect(page.locator('.pc-effect')).toHaveCount(0);
});


test('same-refresh CALLs render one fullscreen ticket at a time in reception order', async ({ page }) => {
  test.setTimeout(20000);
  const waiting=[
    {number:'F10001',state:'waiting',order:1},
    {number:'F10002',state:'waiting',order:2},
    {number:'T10003',state:'waiting',order:3},
  ];
  const calling=waiting.map(x=>({...x,state:'calling'}));
  const h=await installBoard(page,[payload(waiting),payload(calling)]);
  await page.evaluate(()=>window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.04,{persistValue:false}));

  h.next();
  await h.refresh();

  // Data updates immediately even though the fullscreen presentation is serialized.
  await expect(page.locator('#queueGrid .queue-card.calling')).toHaveCount(3);
  await expect.poll(async()=>page.evaluate(()=>document.querySelectorAll('.fx-special-number.call .fx-special-number-value').length),{timeout:3000}).toBe(1);

  await expect.poll(async()=>page.evaluate(
    ()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().history.filter(x=>x.kind==='call').length
  ),{timeout:7000}).toBe(3);

  const d=await diagnostics(page);
  const calls=d.history.filter(x=>x.kind==='call');
  expect(calls.map(x=>x.numbers)).toEqual([['F10001'],['F10002'],['T10003']]);
  expect(d.sequentialCallCount).toBe(3);
  expect(d.maxQueuedCalls).toBeGreaterThanOrEqual(2);
  await waitForFxIdle(page);
});

test('public CALL playback hard-caps a fullscreen special to one number', async ({ page }) => {
  test.setTimeout(15000);
  await page.setViewportSize({width:900,height:1600});
  await installBoard(page,[payload([{number:'F10001',state:'waiting',order:1}])]);
  await page.evaluate(()=>{
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.04,{persistValue:false});
    window.__singleRulePromise=window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
      numbers:['F10001','F10002','F10003','F10004'],
      number:'F10001',kind:'call',fromStatus:'waiting',toStatus:'calling'
    });
  });
  await expect.poll(async()=>page.evaluate(()=>Boolean(document.querySelector('.fx-special-number.call'))),{timeout:3000}).toBe(true);
  const state=await page.evaluate(()=>{
    const root=document.querySelector('.fx-special-number.call');
    return{
      layout:root?.dataset.callLayout,
      duration:Number(root?.dataset.specialDuration||0),
      stableMs:Number(root?.dataset.stableReadableMs||0),
      values:[...root.querySelectorAll('.fx-special-number-value')].map(x=>x.textContent.trim()),
    };
  });
  expect(state.layout).toBe('1x1');
  expect(state.duration).toBe(5800);
  expect(state.stableMs).toBe(3600);
  expect(state.values).toEqual(['F10001']);
  await page.evaluate(()=>window.__singleRulePromise);
});

test('new CALL arriving during CALL queues behind it instead of cutting it off', async ({ page }) => {
  test.setTimeout(20000);
  const h=await installBoard(page,[
    payload([
      {number:'8301',state:'waiting',order:1},
      {number:'8302',state:'waiting',order:2},
    ]),
    payload([
      {number:'8301',state:'calling',order:1},
      {number:'8302',state:'waiting',order:2},
    ]),
    payload([
      {number:'8301',state:'calling',order:1},
      {number:'8302',state:'calling',order:2},
    ]),
  ]);
  await page.evaluate(()=>window.ASOBOON_BOARD_EFFECTS.setSlowdown(.25,{persistValue:false}));

  h.next();await h.refresh();
  await expect.poll(async()=>page.evaluate(()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().activeKind),{timeout:3000}).toBe('call');
  expect((await diagnostics(page)).history.filter(x=>x.kind==='call').map(x=>x.number)).toEqual(['8301']);

  h.next();await h.refresh();
  await expect.poll(async()=>page.evaluate(
    ()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().history.filter(x=>x.kind==='call').length
  ),{timeout:7000}).toBe(2);

  const d=await diagnostics(page);
  expect(d.history.filter(x=>x.kind==='call').map(x=>x.number)).toEqual(['8301','8302']);
  expect(d.interruptedLevelB).toBe(0);
  await waitForFxIdle(page);
});

test('observed queued CALL survives a later done/hold/canceled payload until it is shown', async ({ page }) => {
  test.setTimeout(22000);
  const h=await installBoard(page,[
    payload([
      {number:'8401',state:'waiting',order:1},
      {number:'8402',state:'waiting',order:2},
    ]),
    payload([
      {number:'8401',state:'calling',order:1},
      {number:'8402',state:'calling',order:2},
    ]),
    payload([
      {number:'8401',state:'calling',order:1},
      {number:'8402',state:'done',order:2},
    ]),
  ]);
  await page.evaluate(()=>window.ASOBOON_BOARD_EFFECTS.setSlowdown(.25,{persistValue:false}));

  h.next();await h.refresh();
  await expect.poll(async()=>page.evaluate(()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().activeKind),{timeout:3000}).toBe('call');

  // Simulate the next 5-second poll arriving while the first CALL is still on screen.
  h.next();await h.refresh();
  await expect(page.locator('#queueGrid .queue-card.done .queue-number')).toHaveText('8402');

  await expect.poll(async()=>page.evaluate(
    ()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().history.filter(x=>x.kind==='call').length
  ),{timeout:8000}).toBe(2);

  const history=await page.evaluate(()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().history);
  expect(history.filter(x=>x.kind==='call').map(x=>x.number)).toEqual(['8401','8402']);
  await waitForFxIdle(page);
});

test('reduced-motion CALL still shows only one number with the single-ticket LOW timing', async ({ page }) => {
  test.setTimeout(15000);
  await installBoard(page,[payload([{number:'F10001',state:'waiting',order:1}])],{reducedMotion:true});
  await page.evaluate(()=>window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.025,{persistValue:false}));
  const result=await page.evaluate(async()=>{
    const p=window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
      numbers:['F10001','F10002'],number:'F10001',kind:'call',fromStatus:'waiting',toStatus:'calling'
    });
    await new Promise(r=>setTimeout(r,8));
    const root=document.querySelector('.fx-special-number.call');
    const out={
      duration:Number(root?.dataset.specialDuration||0),
      stable:Number(root?.dataset.stableReadableMs||0),
      values:[...root.querySelectorAll('.fx-special-number-value')].map(x=>x.textContent.trim()),
    };
    await p;
    return out;
  });
  expect(result.duration).toBe(4600);
  expect(result.stable).toBe(3500);
  expect(result.values).toEqual(['F10001']);
});

test('mixed batch closes Level B playback after the first budget overflow', async ({ page }) => {
  test.setTimeout(15000);
  const base=[
    {number:'8201',state:'waiting',order:1},
    {number:'8202',state:'waiting',order:2},
    {number:'8203',state:'waiting',order:3},
    {number:'8204',state:'waiting',order:4},
  ];
  const next=[
    {number:'8201',state:'calling',order:1},
    {number:'8202',state:'canceled',order:2},
    {number:'8203',state:'hold',order:3},
    {number:'8204',state:'done',order:4},
  ];
  const h=await installBoard(page,[payload(base),payload(next)]);
  await page.evaluate(()=>window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.03,{persistValue:false}));
  h.next();
  await h.refresh();
  await waitForFxIdle(page);
  const state=await page.evaluate(()=>({
    diag:window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics(),
    hold:document.querySelector('#queueGrid .queue-card.hold .queue-number')?.textContent||'',
    done:document.querySelector('#queueGrid .queue-card.done .queue-number')?.textContent||'',
  }));
  expect(state.diag.history.map(x=>x.kind)).toEqual(['call','cancel']);
  expect(state.diag.skippedLevelB).toBeGreaterThanOrEqual(2);
  expect(state.diag.budgetClosedBatches).toBeGreaterThanOrEqual(1);
  expect(state.hold).toBe('8203');
  expect(state.done).toBe('8204');
});

test('new CALL aborts a running Level B effect and the interrupted Level B never replays', async ({ page }) => {
  test.setTimeout(15000);
  const h=await installBoard(page,[
    payload([
      {number:'8301',state:'hold',order:1},
      {number:'8302',state:'waiting',order:2},
    ]),
    payload([
      {number:'8301',state:'hold',order:1},
      {number:'8302',state:'calling',order:2},
    ]),
  ]);
  await page.evaluate(()=>{
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(.7,{persistValue:false});
    const card=document.querySelector('#queueGrid .queue-card.hold');
    window.__runningLevelB=window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
      number:'8301',kind:'hold',fromStatus:'waiting',toStatus:'hold',element:card
    });
  });
  await expect.poll(async()=>page.evaluate(()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().activeKind),{timeout:2000}).toBe('hold');
  h.next();
  await h.refresh();
  await expect.poll(async()=>page.evaluate(()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().lastEvent?.kind),{timeout:3000}).toBe('call');
  await page.evaluate(()=>Promise.resolve(window.__runningLevelB));
  await waitForFxIdle(page);
  const d=await diagnostics(page);
  expect(d.interruptedLevelB).toBeGreaterThanOrEqual(1);
  expect(d.history.filter(x=>x.kind==='hold')).toHaveLength(1);
  expect(d.history.filter(x=>x.kind==='call')).toHaveLength(1);
  await expect(page.locator('#queueGrid .queue-card.calling .queue-number')).toHaveText('8302');
});

test('CALL wins priority when the same refresh also contains earlier Level B transitions', async ({ page }) => {
  test.setTimeout(15000);
  const h=await installBoard(page,[
    payload([
      {number:'7041',state:'waiting',order:1},
      {number:'7042',state:'waiting',order:2},
    ]),
    payload([
      {number:'7041',state:'done',order:1},
      {number:'7042',state:'calling',order:2},
    ]),
  ]);
  await page.evaluate(()=>{
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.03,{persistValue:false});
    window.ASOBOON_BOARD_ANIMATIONS.resetForTest();
  });
  // Re-establish the baseline after reset, then apply one refresh containing GUIDED before CALL in row order.
  await h.refresh();
  h.next();
  await h.refresh();
  await expect.poll(async()=>page.evaluate(()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().played),{timeout:6000}).toBeGreaterThanOrEqual(2);
  await waitForFxIdle(page);
  const order=await page.evaluate(()=>window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().history.map(x=>x.kind));
  expect(order.slice(0,2)).toEqual(['call','guided']);
});

test('real call interrupts a running idle event and immediately wins priority', async ({ page }) => {
  const h = await installBoard(page, [
    payload([
      { number: '7201', state: 'waiting', order: 1 },
      { number: '7202', state: 'waiting', order: 2 },
    ]),
    payload([
      { number: '7201', state: 'calling', order: 1 },
      { number: '7202', state: 'waiting', order: 2 },
    ]),
  ]);
  await prepareIdleForTest(page, { ANIMATION_LEVEL: 3 });

  await page.evaluate(() => {
    const idle = window.ASOBOON_BOARD_IDLE_EVENTS;
    void idle.onStableUpdate({ grid: document.getElementById('queueGrid') });
  });
  await expect.poll(async () => (await idleDiagnostics(page)).running).toBe(true);

  h.next();
  await h.refresh();

  await expect.poll(async () => (await idleDiagnostics(page)).realInterrupts).toBeGreaterThanOrEqual(1);
  await expect.poll(async () => (await idleDiagnostics(page)).running).toBe(false);
  await expect.poll(async () => {
    const d = await diagnostics(page);
    return d.history.some(x => x.number === '7201' && x.kind === 'call');
  }, { timeout: 3000 }).toBe(true);
  await expect(page.locator('#queueGrid .queue-card.calling .queue-number')).toHaveText('7201');
  await expect(page.locator('.idle-shape,.idle-canvas,.idle-svg,.idle-background')).toHaveCount(0);
});

test('new reception data suppresses idle events even without a status transition', async ({ page }) => {
  const h = await installBoard(page, [
    payload([{ number: '7301', state: 'waiting', order: 1 }]),
    payload([
      { number: '7301', state: 'waiting', order: 1 },
      { number: '7302', state: 'waiting', order: 2 },
    ]),
  ]);
  await prepareIdleForTest(page);
  h.next();
  await h.refresh();

  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['7301','7302']);
  expect((await idleDiagnostics(page)).played).toBe(0);
});

test('recent idle history prevents immediate event repetition', async ({ page }) => {
  const current = payload([{ number: '7401', state: 'waiting', order: 1 }]);
  await installBoard(page, [current]);
  await prepareIdleForTest(page, { ANIMATION_LEVEL: 1, RARE_EVENTS_ENABLED: false });

  for (let i = 0; i < 5; i += 1) {
    await page.evaluate(() => void window.ASOBOON_BOARD_IDLE_EVENTS.onStableUpdate({ grid: document.getElementById('queueGrid') }));
    await expect.poll(async () => (await idleDiagnostics(page)).running, { timeout: 5000 }).toBe(false);
  }
  const d = await idleDiagnostics(page);
  expect(d.history.length).toBe(5);
  expect(new Set(d.history.map(x => x.id)).size).toBe(5);
});

test('communication error cancels idle entertainment and leaves no temporary layers', async ({ page }) => {
  const current = payload([{ number: '7501', state: 'waiting', order: 1 }]);
  await installBoard(page, [current]);
  await prepareIdleForTest(page, { ANIMATION_LEVEL: 3 });

  await page.evaluate(() => void window.ASOBOON_BOARD_IDLE_EVENTS.onStableUpdate({ grid: document.getElementById('queueGrid') }));
  await expect.poll(async () => (await idleDiagnostics(page)).running).toBe(true);
  await page.evaluate(() => window.ASOBOON_BOARD_IDLE_EVENTS.onCommunicationError());

  await expect.poll(async () => (await idleDiagnostics(page)).running).toBe(false);
  await expect(page.locator('.idle-shape,.idle-canvas,.idle-svg,.idle-background')).toHaveCount(0);
  const cleanup = await idleDiagnostics(page);
  expect(cleanup.activeAnimations).toBe(0);
  expect(cleanup.activeTimers).toBe(0);
  const runtime = await page.evaluate(() => window.ASOBOON_BOARD_EFFECTS.diagnostics());
  expect(runtime.activeScopes).toBe(0);
});

test('idle reduced-motion mode caps animation level and keeps real numbers untouched', async ({ page }) => {
  const current = payload([
    { number: '7601', state: 'waiting', order: 1 },
    { number: '7602', state: 'calling', order: 2 },
  ]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installBoard(page, [current]);
  await prepareIdleForTest(page, { ANIMATION_LEVEL: 3 });

  const d = await idleDiagnostics(page);
  expect(d.reduced).toBe(true);
  expect(d.effectiveLevel).toBe(1);
  await expect(page.locator('#queueGrid .queue-number')).toHaveText(['7601','7602']);
});


test('POMPON and CHIRU optimized atlases are present and bounded for kiosk use', async () => {
  const characterAtlas = fs.statSync('miniapp-v2/develop/board/assets/pompon-chiru-atlas-v2.webp');
  const effectAtlas = fs.statSync('miniapp-v2/develop/board/assets/pompon-chiru-effects-atlas-v2.webp');
  expect(characterAtlas.size).toBeGreaterThan(50000);
  expect(characterAtlas.size).toBeLessThan(700000);
  expect(effectAtlas.size).toBeGreaterThan(20000);
  expect(effectAtlas.size).toBeLessThan(350000);

  const assets = fs.readFileSync('miniapp-v2/develop/board/board-character-assets.js','utf8');
  expect(assets).toContain("pompon_dash");
  expect(assets).toContain("chiru_retort");
  expect(assets).toContain("impact_starburst");
  expect(assets).toContain("dizzy_spiral");
});

test('entertainment director runs three story arcs with callbacks, quiet beats and jackpot slots', async ({ page }) => {
  await installBoard(page, [payload([{ number:'8101', state:'waiting', order:1 }])]);
  const result = await page.evaluate(() => window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.simulateShowForTest(12345));
  expect(result.scheduler).toBe('show-director-v1');
  expect(result.arcCount).toBe(3);
  expect(result.totalBeats).toBe(33);
  expect(result.quietBeats).toBe(6);
  expect(result.pureFxBeats).toBe(2);
  expect(result.sourceFxShare).toBeLessThan(.10);
  expect(result.megaSlots).toBe(3);
  expect(result.callbackBeats).toBeGreaterThanOrEqual(3);
  expect(result.aftermathBeats).toBeGreaterThanOrEqual(3);
  expect(result.maxNonCharacterGap).toBeLessThanOrEqual(2);
  expect(result.jackpotEvents).toEqual(expect.arrayContaining(['MEGA_GREAT_CRASH','MEGA_SCREEN_TAKEOVER','FW_KNOCK_KNOCK_POMPON']));
  expect(new Set(result.rows.map(x=>x.arc))).toEqual(new Set(['BALL_CHAOS','CHASE_COMEDY','FOURTH_WALL_MYSTERY']));
});

test('four representative POMPON CHIRU stories play and fully clean up without changing ticket data', async ({ page }) => {
  test.setTimeout(20000);
  const h = await installBoard(page, [payload([
    { number:'8201', state:'waiting', order:1 },
    { number:'8202', state:'calling', order:2 },
    { number:'8203', state:'hold', order:3 },
  ])]);
  await page.evaluate(() => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.02,{persistValue:false});
    window.ASOBOON_BOARD_CHARACTER_EVENTS.resetForTest();
  });
  const ids=['POMPON_BRAKE_FAIL','DUO_CHASE_CATCH','PEEK_DISCOVERY','BALL_RIDE_FAIL'];
  for(const id of ids){
    const result=await page.evaluate(async eventId=>{
      const fx=window.ASOBOON_BOARD_EFFECTS;
      fx.resetPerformanceBaseline();
      const played=await window.ASOBOON_BOARD_CHARACTER_EVENTS.playEventForTest(eventId);
      return{
        played,
        char:window.ASOBOON_BOARD_CHARACTER_EVENTS.getDiagnostics(),
        runtime:fx.diagnostics(),
        numbers:[...document.querySelectorAll('#queueGrid .queue-number')].map(x=>x.textContent.trim()),
        tempNodes:document.querySelectorAll('.pc-sprite,.pc-giant-ball,.pc-mega-wash').length,
      };
    },id);
    expect(result.played.played,id).toBe(true);
    expect(result.char.running,id).toBe(false);
    expect(result.runtime.activeScopes,id).toBe(0);
    expect(result.runtime.domDeltaPeak,id).toBeLessThanOrEqual(20);
    expect(result.tempNodes,id).toBe(0);
    expect(result.numbers,id).toEqual(['8201','8202','8203']);
  }
  expect(h.pageErrors).toEqual([]);
});

test('jackpot character scenes fill the stage, clean up, and preserve real ticket data', async ({ page }) => {
  test.setTimeout(20000);
  const h = await installBoard(page, [payload([
    { number:'8291', state:'waiting', order:1 },
    { number:'8292', state:'calling', order:2 },
  ])]);
  await page.evaluate(() => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.015,{persistValue:false});
    window.ASOBOON_BOARD_CHARACTER_EVENTS.resetForTest();
  });
  for(const id of ['MEGA_SCREEN_TAKEOVER','MEGA_GREAT_CRASH']){
    const result=await page.evaluate(async eventId=>{
      const fx=window.ASOBOON_BOARD_EFFECTS;
      fx.resetPerformanceBaseline();
      const played=await window.ASOBOON_BOARD_CHARACTER_EVENTS.playEventForTest(eventId);
      return{
        played,
        runtime:fx.diagnostics(),
        numbers:[...document.querySelectorAll('#queueGrid .queue-number')].map(x=>x.textContent.trim()),
        tempNodes:document.querySelectorAll('.pc-sprite,.pc-giant-ball,.pc-mega-wash').length,
      };
    },id);
    expect(result.played.played,id).toBe(true);
    expect(result.runtime.activeScopes,id).toBe(0);
    expect(result.runtime.domDeltaPeak,id).toBeLessThanOrEqual(20);
    expect(result.tempNodes,id).toBe(0);
    expect(result.numbers,id).toEqual(['8291','8292']);
  }
  expect(h.pageErrors).toEqual([]);
});

test('real data change immediately interrupts a running character story', async ({ page }) => {
  await installBoard(page, [payload([{ number:'8301', state:'waiting', order:1 }])]);
  await page.evaluate(() => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.5,{persistValue:false});
    window.ASOBOON_BOARD_CHARACTER_EVENTS.resetForTest();
    window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.resetForTest();
    void window.ASOBOON_BOARD_CHARACTER_EVENTS.playEventForTest('BALL_RIDE_FAIL');
  });
  await expect.poll(async () => (await characterDiagnostics(page)).running).toBe(true);
  await page.evaluate(() => window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.onRealChange());
  await waitForCharacterIdle(page);
  const d=await characterDiagnostics(page);
  expect(d.canceled).toBeGreaterThanOrEqual(1);
  expect(d.running).toBe(false);
});

test('a genuine call triggers the number-first SPECIAL while the real calling number remains authoritative', async ({ page }) => {
  const h = await installBoard(page, [
    payload([{ number:'8401', state:'waiting', order:1 }]),
    payload([{ number:'8401', state:'calling', order:1 }]),
  ]);
  await page.evaluate(() => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.05,{persistValue:false});
    window.ASOBOON_BOARD_CHARACTER_EVENTS.resetForTest();
  });
  h.next();
  await h.refresh();
  await expect.poll(async () => page.evaluate(() => window.ASOBOON_BOARD_ANIMATIONS.getDiagnostics().played), { timeout:4000 }).toBeGreaterThanOrEqual(1);
  expect((await characterDiagnostics(page)).callPlayed).toBe(0);
  await expect(page.locator('#queueGrid .queue-card.calling .queue-number')).toHaveText('8401');
  await waitForFxIdle(page);
  await expect(page.locator('#queueGrid .queue-card.calling .queue-number')).toHaveText('8401');
  expect(h.pageErrors).toEqual([]);
});

test('character engine adds no RAF or canvas owners beyond the shared runtime', async () => {
  const assets=fs.readFileSync('miniapp-v2/develop/board/board-character-assets.js','utf8');
  const chars=fs.readFileSync('miniapp-v2/develop/board/board-character-events.js','utf8');
  const director=fs.readFileSync('miniapp-v2/develop/board/board-entertainment-director.js','utf8');
  const sourcefx=fs.readFileSync('miniapp-v2/develop/board/board-source-effects.js','utf8');
  const fourthAssets=fs.readFileSync('miniapp-v2/develop/board/board-fourth-wall-assets.js','utf8');
  const fourthEvents=fs.readFileSync('miniapp-v2/develop/board/board-fourth-wall-events.js','utf8');
  for(const code of [assets,chars,director,sourcefx,fourthAssets,fourthEvents]){
    expect(code).not.toContain('requestAnimationFrame(');
    expect(code).not.toMatch(/createElement\\(['"]canvas['"]\\)/);
  }
});


test('normal entertainment rotation is new-source-only and legacy mystery residents are excluded', async ({ page }) => {
  await installBoard(page, [payload([{ number:'8501', state:'waiting', order:1 }])]);
  const state=await page.evaluate(() => ({
    director:window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.getDiagnostics(),
    chars:window.ASOBOON_BOARD_CHARACTER_EVENTS.events.map(x=>x.id),
    sourceFx:window.ASOBOON_BOARD_SOURCE_EFFECTS.getDiagnostics(),
  }));
  expect(state.director.legacyIdleInNormalRotation).toBe(false);
  expect(state.chars).toEqual(expect.arrayContaining(['POMPON_PEEK','POMPON_SPARKLE_SMUG','POMPON_STAR_SHOCK','POMPON_OOPS_QUESTION','CHIRU_PEEK','CHIRU_SNEAK','CHIRU_STAR_DODGE','CHIRU_ALERT_SHOCK','POMPON_BRAKE_FAIL','POMPON_SMUG_OOPS','POMPON_STAR_FLYBACK','DUO_CHASE_CATCH','DUO_BOAST_DISBELIEF','DUO_FAILURE_SCOLD','DUO_OH_NO_ESCAPE','DUO_FRIENDSHIP_OOPS']));
  expect(state.chars).not.toEqual(expect.arrayContaining(['POMPON_DASH_BY','CHIRU_WATCH','CHIRU_EXASPERATED']));
  expect(state.sourceFx.sourcePolicy).toBe('idle-only-effects_pack_v2');
  expect(state.sourceFx.semanticPolicy).toBe('context-matched-only');
  expect(state.sourceFx.events).toEqual(expect.arrayContaining(['FX_MAGIC_STAR_PASS','FX_SPARKLE_SWEEP','FX_CARD_GLINT','FX_SPEED_PASS','FX_DUST_GUST','FX_MAGIC_TRAIL']));
  expect(state.sourceFx.events).not.toEqual(expect.arrayContaining(['FX_DUST_BOUNCE','FX_OFFSCREEN_BONK','FX_STAR_POP']));
});

test('source asset database locks approved sources and contextual use rules', async () => {
  const db=JSON.parse(fs.readFileSync('miniapp-v2/develop/board/assets/source-assets-db.json','utf8'));
  expect(db.database_version).toBe('1.6.0');
  expect(db.source_archive_verification.runtime_reads_source_archives).toBe(false);
  expect(db.source_archive_verification.archives).toHaveLength(3);
  expect(db.runtime_policy.legacy_visual_assets_allowed).toBe(false);
  expect(db.runtime_policy.approved_sources).toEqual(expect.arrayContaining(['POMPON_CHIRU_assets_draft_40 2.zip','effects_pack_v2.zip']));
  expect(db.counts.characters).toBe(40);
  expect(db.counts.effects_total).toBe(589);
  const chiruWatch=db.characters.find(x=>x.id==='chiru_watch');
  const duoCatch=db.characters.find(x=>x.id==='duo_runaway_crash');
  expect(chiruWatch.standalone_ok).toBe(false);
  expect(duoCatch.semantic).toBe('catch');
  expect(db.contextual_rules.jump_arc).toContain('衝突表現には使用禁止');
  expect(db.runtime_event_rules.standalone_character_events).toEqual(expect.arrayContaining(['POMPON_PEEK','POMPON_SPARKLE_SMUG','POMPON_STAR_SHOCK','POMPON_OOPS_QUESTION','CHIRU_PEEK','CHIRU_SNEAK','CHIRU_STAR_DODGE','CHIRU_ALERT_SHOCK']));
  expect(db.runtime_event_rules.forbidden_standalone_character_assets).toEqual(expect.arrayContaining(['chiru_watch','chiru_exasperated','chiru_retort']));
  expect(db.runtime_event_rules.source_fx_events).toEqual(['FX_MAGIC_STAR_PASS','FX_SPARKLE_SWEEP','FX_CARD_GLINT','FX_SPEED_PASS','FX_DUST_GUST','FX_MAGIC_TRAIL']);
  expect(db.stories.some(x=>x.id==='DUO_CHASE_CATCH')).toBe(true);
  expect(db.stories.some(x=>x.id==='MEGA_GREAT_CRASH')).toBe(true);
  expect(db.stories.some(x=>x.id==='MEGA_SCREEN_TAKEOVER')).toBe(true);
  expect(db.runtime_event_rules.scheduler).toBe('show-director-v1');
  expect(db.runtime_event_rules.show_director.arcs).toEqual(['BALL_CHAOS','CHASE_COMEDY','FOURTH_WALL_MYSTERY']);
  expect(db.runtime_event_rules.show_director.max_pure_fx_in_row).toBe(1);
  expect(db.runtime_event_rules.show_director.character_force_after_ms).toBe(25000);
  expect(db.runtime_event_rules.show_director.mega_min_interval_ms).toBe(90000);
  expect(db.runtime_event_rules.shuffle_bag.deprecated).toBe(true);
  expect(db.runtime_event_rules.shuffle_bag.used_by_runtime).toBe(false);
  expect(db.pattern_catalog.total_idle_patterns).toBe(49);
  expect(db.pattern_catalog.mega_story).toEqual(['MEGA_SCREEN_TAKEOVER','MEGA_GREAT_CRASH']);
  expect(db.counts.runtime_idle_patterns).toBe(49);
  expect(db.counts.fourth_wall_implementation_assets).toBe(80);
  expect(db.fourth_wall_inventory.total_implementation_assets).toBe(80);
  expect(db.runtime_event_rules.fourth_wall_rules.source_only).toBe(true);
});


test('character pacing is deliberately slower while call delivery stays separate', async ({ page }) => {
  await installBoard(page, [payload([{ number:'8601', state:'waiting', order:1 }])]);
  const state=await page.evaluate(() => ({
    chars:window.ASOBOON_BOARD_CHARACTER_EVENTS.getDiagnostics(),
    sourceFx:window.ASOBOON_BOARD_SOURCE_EFFECTS.getDiagnostics(),
    assets:window.ASOBOON_BOARD_CHARACTER_ASSETS.diagnostics(),
  }));
  expect(state.chars.idlePace).toBeGreaterThanOrEqual(1.4);
  expect(state.chars.sceneRecipeCount).toBe(23);
  expect(state.assets.anchorCount).toBe(30);
  expect(state.sourceFx.pace).toBeGreaterThanOrEqual(1.3);
  expect(state.sourceFx.statusAssetPolicy).toBe('generated-only');
  expect(state.sourceFx.statusWebpAssets).toBe(false);
  expect(state.assets.effectRules.dodge).toEqual(expect.arrayContaining(['jump_arc','speed_slash']));
  expect(state.assets.effectRules.impact).not.toContain('jump_arc');
  expect(state.assets.effectRules.impact).not.toContain('sparkle_gold');
});

test('HOLD is a loud local card special and never takes over the screen', async () => {
  const code=fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  expect(code).toContain("playHoldCardFx({element,frame})");
  expect(code).toContain("fx-local-clamp");
  expect(code).toContain("fx-local-spark");
  expect(code).not.toContain("specialNumberTakeover(number,'hold'");
  expect(code).not.toContain("specialScreen('hold'");
  expect(code).not.toContain("pachinkoBurst('hold'");
  expect(code).not.toContain("SOURCEFX?.playStatusReaction?.('hold'");
  expect(code).not.toContain('const CHAR=');
});

test('CALL is the only fullscreen status; GUIDED HOLD and CANCEL are generated local specials', async () => {
  const code=fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  const css=fs.readFileSync('miniapp-v2/develop/board/board.css','utf8');
  expect(code).toContain('const MAX_CONCURRENT=1;');
  expect(code).toContain("specialNumberTakeover(values,'call'");
  expect(code).toContain("specialScreen('call'");
  expect(code).toContain("pachinkoBurst('call'");
  for(const kind of ['guided','hold','cancel']){
    expect(code).not.toContain(`specialNumberTakeover(number,'${kind}'`);
    expect(code).not.toContain(`specialScreen('${kind}',focusRect`);
    expect(code).not.toContain(`pachinkoBurst('${kind}',focusRect`);
    expect(code).toContain(`play${kind[0].toUpperCase()+kind.slice(1)}CardFx`);
  }
  expect(code).not.toContain('SOURCEFX?.playStatusReaction?.');
  expect(css).toContain('Hard safety guard: only CALL may ever take over the full screen');
  expect(css).toContain('.fx-local-status.guided');
  expect(css).toContain('.fx-local-status.hold');
  expect(css).toContain('.fx-local-status.cancel');
  expect(code).not.toContain('onomatopoeia(');
  expect(code).not.toContain('const CHAR=');
});

test('composition guard v2 uses live character rects and area overlap instead of stale scene points', async ({ page }) => {
  await installBoard(page,[payload([{number:'8635',state:'waiting',order:1}])]);
  const result=await page.evaluate(()=>{
    const fx=window.ASOBOON_BOARD_EFFECTS;
    const assets=window.ASOBOON_BOARD_CHARACTER_ASSETS;
    const el=assets.createCharacter('pompon_dash');
    el.dataset.sceneX='80';
    el.dataset.sceneY='80';
    el.dataset.sceneScale='1';
    el.dataset.sceneFlip='1';
    el.style.opacity='1';
    el.style.transform='translate3d(392px,532px,0) scale(1)';
    fx.getLayer('front').appendChild(el);

    const live=fx.characterAnchorPoint(el,'FACE_SAFE','local');
    const snapshot=fx.compositionSnapshot();
    const face=snapshot.faces[0];
    const center={x:face.left+face.width/2,y:face.top+face.height/2};
    const guarded=fx.resolveEffectPoint(center,{width:96,height:96,phase:'reaction'});
    const guardBox={left:guarded.x-48,top:guarded.y-48,width:96,height:96,right:guarded.x+48,bottom:guarded.y+48};
    const faceOverlap=fx.overlapRatio(guardBox,face);
    const overlay=fx.chooseOverlayPlacement({left:450,top:650,width:180,height:80,right:630,bottom:730},{width:520,height:210,giant:true});
    const textBox={left:overlay.x-260,top:overlay.y-105,width:520,height:210,right:overlay.x+260,bottom:overlay.y+105};
    const textFaceOverlap=fx.overlapRatio(textBox,face);
    const start={x:face.left-180,y:center.y};
    const base=0;
    const routed=fx.rerouteRay(start,base,460,{radius:34});
    el.remove();
    return{
      live,
      face,
      guarded,
      faceOverlap,
      textFaceOverlap,
      routed,
      composition:fx.diagnostics().composition,
    };
  });

  expect(result.live.x).toBeGreaterThan(350);
  expect(result.guarded.adjusted).toBe(true);
  expect(result.faceOverlap).toBeLessThanOrEqual(0.12);
  expect(result.textFaceOverlap).toBeLessThanOrEqual(0.16);
  expect(Math.abs(result.routed)).toBeGreaterThan(0.01);
  expect(result.composition.snapshots).toBeGreaterThan(0);
  expect(result.composition.adjustments).toBeGreaterThan(0);
  expect(result.composition.textPlacements).toBeGreaterThan(0);
  expect(result.composition.rayReroutes).toBeGreaterThan(0);
});

test('CALL owns the giant-number stage while Level B stays bounded around its source card', async () => {
  const code=fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  expect(code).toContain('function specialFocusRect()');
  expect(code).toContain("specialScreen('call',focusRect");
  expect(code).toContain("pachinkoBurst('call',focusRect");
  expect(code).toContain("runParticles('call',focusRect");
  expect(code).toContain("function localFxBounds(rect,{x=2.7,y=2.5}={})");
  expect(code).toContain("localStatusStage('guided',source.rect)");
  expect(code).toContain("localStatusStage('hold',source.rect)");
  expect(code).toContain("localStatusStage('cancel',source.rect)");
  expect(code).not.toContain("SOURCEFX?.playStatusReaction?.");
});

test('Level B specials are loud, local, text-free and fully clean up', async ({ page }) => {
  test.setTimeout(30000);
  await installBoard(page,[payload([{number:'8633',state:'waiting',order:1}])]);
  await expect(page.locator('#queueGrid .queue-card')).toHaveCount(1);

  for(const kind of ['guided','hold','cancel']){
    await page.evaluate(kind=>{
      const fx=window.ASOBOON_BOARD_EFFECTS;
      fx.setSlowdown(0.35,{persistValue:false});
      const card=document.querySelector('#queueGrid .queue-card');
      window.__localStatusPromise=window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
        number:'8633',kind,fromStatus:'waiting',
        toStatus:kind==='guided'?'done':kind==='hold'?'hold':'canceled',
        element:card,
      });
    },kind);

    await expect.poll(async()=>page.evaluate(kind=>Boolean(document.querySelector('.fx-local-status.'+kind)),kind),{timeout:4000}).toBe(true);
    const live=await page.evaluate(kind=>{
      const el=document.querySelector('.fx-local-status.'+kind);
      const card=document.querySelector('#queueGrid .queue-card');
      const er=el?.getBoundingClientRect();
      const cr=card?.getBoundingClientRect();
      return{
        text:el?.textContent||'',
        aria:el?.getAttribute('aria-hidden')||'',
        width:er?.width||0,
        height:er?.height||0,
        cardWidth:cr?.width||0,
        cardHeight:cr?.height||0,
        giant:document.querySelectorAll('.fx-special-number.'+kind).length,
        fullscreen:document.querySelectorAll('.fx-special-screen.'+kind+',.fx-pachinko-burst.'+kind+',.fx-status-finale.'+kind).length,
        characters:document.querySelectorAll('.pc-character').length,
      };
    },kind);
    expect(live.text).toBe('');
    expect(live.aria).toBe('true');
    expect(live.width).toBeLessThanOrEqual(live.cardWidth*2.71+2);
    expect(live.height).toBeLessThanOrEqual(live.cardHeight*2.51+2);
    expect(live.giant).toBe(0);
    expect(live.fullscreen).toBe(0);
    expect(live.characters).toBe(0);

    await page.evaluate(()=>window.__localStatusPromise);
    await expect(page.locator('.fx-local-status,.fx-local-card-ghost')).toHaveCount(0);
  }

  await waitForFxIdle(page);
});

test('Level B choreography stays distinct: departure, clamp and staged destruction', async () => {
  const code=fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  const css=fs.readFileSync('miniapp-v2/develop/board/board.css','utf8');

  expect(code).toContain("streak.className='fx-local-streak'");
  expect(code).toContain("clampEl.className='fx-local-clamp '+side");
  expect(code).toContain("spark.className='fx-local-spark'");
  expect(code).toContain("crack.className='fx-local-crack'");
  expect(code).toContain("piece.className='fx-local-shard '+(large?'large':'small')");
  expect(css).toContain('.fx-local-status.guided::before');
  expect(css).toContain('.fx-local-status.hold::before');
  expect(css).toContain('.fx-local-status.cancel::before');
  expect(css).toContain('.fx-local-shard.large');
  expect(css).toContain('.fx-local-shard.small');
});

test('CALL takes over the screen with a stable readable signature number', async ({ page }) => {
  test.setTimeout(15000);
  await page.setViewportSize({width:900,height:1600});
  await installBoard(page,[payload([{number:'F99999',state:'waiting',order:1}])]);
  await page.evaluate(()=>{
    const fx=window.ASOBOON_BOARD_EFFECTS;
    // Keep this one visual-readability test slow enough to observe the stable window reliably.
    fx.setSlowdown(0.20,{persistValue:false});
    const card=document.querySelector('#queueGrid .queue-card');
    window.__callNumberPromise=window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
      number:'F99999',kind:'call',fromStatus:'waiting',toStatus:'calling',element:card,
    });
  });

  await expect.poll(async()=>page.evaluate(()=>Boolean(document.querySelector('.fx-special-number.call'))),{timeout:4000}).toBe(true);
  const live=await page.evaluate(()=>{
    const root=document.querySelector('.fx-special-number.call');
    const value=root?.querySelector('.fx-special-number-value');
    return{
      number:value?.textContent?.trim()||'',
      duration:Number(root?.dataset.specialDuration||0),
      stableMs:Number(root?.dataset.stableReadableMs||0),
      count:Number(root?.dataset.callCount||0),
      layout:root?.dataset.callLayout||'',
      renderHeightVh:Number(value?.dataset.renderHeightVh||0),
      widthRatio:Number(value?.dataset.renderWidthRatio||0),
      characters:document.querySelectorAll('.pc-character').length,
      words:document.querySelectorAll('.fx-onomatopoeia,.fx-special-number-kicker,.fx-special-number-status').length,
      burst:Boolean(document.querySelector('.fx-pachinko-burst.call')),
    };
  });
  expect(live.number).toBe('F99999');
  expect(live.duration).toBe(5800);
  expect(live.stableMs).toBe(3600);
  expect(live.count).toBe(1);
  expect(live.layout).toBe('1x1');
  expect(live.renderHeightVh).toBeGreaterThanOrEqual(14);
  expect(live.widthRatio).toBeLessThanOrEqual(.921);
  expect(live.characters).toBe(0);
  expect(live.words).toBe(0);
  expect(live.burst).toBe(true);

  await expect.poll(async()=>page.evaluate(()=>{
    const root=document.querySelector('.fx-special-number.call');
    if(!root)return 0;
    return Number(getComputedStyle(root).opacity);
  }),{timeout:1800,intervals:[40,60,80]}).toBeGreaterThanOrEqual(.98);

  const stable=await page.evaluate(()=>{
    const root=document.querySelector('.fx-special-number.call');
    if(!root)return null;
    const style=getComputedStyle(root);
    const value=root.querySelector('.fx-special-number-value');
    const vr=value?.getBoundingClientRect();
    return{
      opacity:Number(style.opacity),
      transform:style.transform,
      blur:getComputedStyle(value).filter,
      valueText:value?.textContent||'',
      viewportHeight:innerHeight,
      valueHeight:vr?.height||0,
    };
  });
  expect(stable).not.toBeNull();
  expect(stable.opacity).toBeGreaterThanOrEqual(.98);
  expect(stable.blur).toBe('none');
  expect(stable.valueText).toBe('F99999');

  await page.evaluate(()=>window.__callNumberPromise);
  await expect(page.locator('.fx-special-number,.fx-pachinko-burst,.pc-character')).toHaveCount(0);
});

test('HOLD makes the card the local main actor and never mounts a character or giant number', async ({ page }) => {
  test.setTimeout(15000);
  await installBoard(page,[payload([{number:'8636',state:'waiting',order:1}])]);
  await expect(page.locator('#queueGrid .queue-card')).toHaveCount(1);
  await page.evaluate(()=>{
    const fx=window.ASOBOON_BOARD_EFFECTS;
    fx.setSlowdown(0.35,{persistValue:false});
    const card=document.querySelector('#queueGrid .queue-card');
    window.__holdCompositionPromise=window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
      number:'8636',kind:'hold',fromStatus:'waiting',toStatus:'hold',element:card,
    });
  });

  await expect.poll(async()=>page.evaluate(()=>Boolean(document.querySelector('.fx-local-status.hold'))),{timeout:4000}).toBe(true);
  const live=await page.evaluate(()=>{
    const local=document.querySelector('.fx-local-status.hold');
    const ghost=document.querySelector('.fx-local-card-ghost.fx-hold-ghost');
    return{
      local:Boolean(local),
      ghostNumber:ghost?.querySelector('.queue-number')?.textContent?.trim()||'',
      characters:document.querySelectorAll('.pc-character').length,
      giant:document.querySelectorAll('.fx-special-number.hold').length,
      clamps:document.querySelectorAll('.fx-local-status.hold .fx-local-clamp').length,
    };
  });
  expect(live.local).toBe(true);
  expect(live.ghostNumber).toBe('8636');
  expect(live.characters).toBe(0);
  expect(live.giant).toBe(0);
  expect(live.clamps).toBe(2);

  await page.evaluate(()=>window.__holdCompositionPromise);
  await expect(page.locator('.fx-local-status,.fx-local-card-ghost,.fx-special-number.hold,.pc-sprite')).toHaveCount(0);
});

test('source status effects use the shared composition guard', async () => {
  const code=fs.readFileSync('miniapp-v2/develop/board/board-source-effects.js','utf8');
  expect(code).toContain('guardedLocalPoint');
  expect(code).toContain('M.resolveEffectPoint');
  expect(code).toContain("phase:semantic==='impact'?'impact':'reaction'");
});

test('choreography guard v3 tracks both faces in DUO sprites and pose-specific face zones', async ({ page }) => {
  await installBoard(page,[payload([{number:'8637',state:'waiting',order:1}])]);
  const result=await page.evaluate(()=>{
    const fx=window.ASOBOON_BOARD_EFFECTS;
    const assets=window.ASOBOON_BOARD_CHARACTER_ASSETS;
    const duo=assets.createCharacter('duo_failure_scold');
    duo.dataset.sceneFlip='1';
    duo.dataset.pcOwner='DUO';
    duo.style.opacity='1';
    duo.style.transform='translate3d(300px,520px,0) scale(1)';
    fx.getLayer('front').appendChild(duo);
    const snap=fx.compositionSnapshot();
    const faces=snap.faces.map(x=>({left:x.left,top:x.top,width:x.width,height:x.height,asset:x.asset}));
    duo.remove();
    return{
      faces,
      duoZones:assets.CHARACTER_VISUAL_ZONES.duo_failure_scold.faces,
      dashZones:assets.CHARACTER_VISUAL_ZONES.pompon_dash.faces,
      assetVersion:assets.version,
    };
  });
  expect(result.assetVersion).toBe('3.4.0');
  expect(result.duoZones).toHaveLength(2);
  expect(result.faces).toHaveLength(2);
  expect(result.faces.every(x=>x.asset==='duo_failure_scold')).toBe(true);
  expect(result.dashZones[0][0]).toBeGreaterThan(0.6);
});

test('choreography guard v3 enforces per-beat visual budgets and reaction ownership', async ({ page }) => {
  await installBoard(page,[payload([{number:'8638',state:'waiting',order:1}])]);
  const result=await page.evaluate(()=>{
    const fx=window.ASOBOON_BOARD_EFFECTS;
    fx.resetPerformanceBaseline();
    fx.beginChoreography('budget-test',{budgets:{secondary:1,impact:1,reaction:1,typography:1,foreground:1,flash:1}});
    fx.setChoreographyPhase('action','POMPON');
    const first=fx.requestVisual('secondary',{priority:'secondary'});
    const second=fx.requestVisual('secondary',{priority:'secondary'});
    fx.setChoreographyPhase('reaction','CHIRU');
    const third=fx.requestVisual('secondary',{priority:'secondary'});
    const during={
      phase:document.documentElement.dataset.boardChoreoPhase,
      attention:document.documentElement.dataset.boardAttentionOwner,
    };
    const ended=fx.endChoreography('test-complete');
    const diag=fx.diagnostics();
    return{
      first,second,third,during,ended,
      active:diag.choreography.active,
      last:diag.choreography.last,
      stats:diag.choreography.stats,
      phaseAttr:document.documentElement.hasAttribute('data-board-choreo-phase'),
      attentionAttr:document.documentElement.hasAttribute('data-board-attention-owner'),
    };
  });
  expect(result.first).toBe(true);
  expect(result.second).toBe(false);
  expect(result.third).toBe(true);
  expect(result.during).toEqual({phase:'reaction',attention:'CHIRU'});
  expect(result.active).toBeNull();
  expect(result.phaseAttr).toBe(false);
  expect(result.attentionAttr).toBe(false);
  expect(result.stats.budgetDrops).toBe(1);
  expect(result.stats.reactionWindows).toBe(1);
  expect(result.last.history.map(x=>x.phase)).toEqual(expect.arrayContaining(['setup','action','reaction','end']));
});

test('adaptive manga typography uses choreography placement without covering live faces', async ({ page }) => {
  await installBoard(page,[payload([{number:'8639',state:'waiting',order:1}])]);
  const result=await page.evaluate(()=>{
    const fx=window.ASOBOON_BOARD_EFFECTS;
    const assets=window.ASOBOON_BOARD_CHARACTER_ASSETS;
    const p=assets.createCharacter('pompon_oops');
    p.dataset.sceneFlip='1';
    p.dataset.pcOwner='POMPON';
    p.style.opacity='1';
    p.style.transform='translate3d(410px,610px,0) scale(1.12)';
    fx.getLayer('front').appendChild(p);
    fx.resetPerformanceBaseline();
    fx.beginChoreography('type-test');
    fx.setChoreographyPhase('impact','TARGET');
    const placement=fx.chooseTypographyPlacement({left:430,top:640,width:220,height:90,right:650,bottom:730},{width:620,height:230,giant:true});
    const snap=fx.compositionSnapshot();
    const face=snap.faces[0];
    const box={
      left:placement.x-620*placement.scale/2,
      top:placement.y-230*placement.scale/2,
      width:620*placement.scale,
      height:230*placement.scale,
      right:placement.x+620*placement.scale/2,
      bottom:placement.y+230*placement.scale/2,
    };
    const overlap=fx.overlapRatio(box,face);
    fx.endChoreography('test-complete');
    p.remove();
    return{placement,overlap,stats:fx.diagnostics().choreography.stats};
  });
  expect(result.placement.scale).toBeGreaterThanOrEqual(0.72);
  expect(result.placement.scale).toBeLessThanOrEqual(1);
  expect(result.overlap).toBeLessThanOrEqual(0.22);
  expect(result.stats.adaptiveTypography).toBeGreaterThan(0);
});

test('CANCEL keeps TARGET as the local attention owner and fully clears the card shatter', async ({ page }) => {
  test.setTimeout(15000);
  await installBoard(page,[payload([{number:'8641',state:'waiting',order:1}])]);
  const result=await page.evaluate(async()=>{
    const fx=window.ASOBOON_BOARD_EFFECTS;
    fx.setSlowdown(0.12,{persistValue:false});
    fx.resetPerformanceBaseline();
    const card=document.querySelector('#queueGrid .queue-card');
    let characterPeak=0,localPeak=0,giantPeak=0,shardPeak=0;
    const observer=new MutationObserver(()=>{
      characterPeak=Math.max(characterPeak,document.querySelectorAll('.pc-character').length);
      localPeak=Math.max(localPeak,document.querySelectorAll('.fx-local-status.cancel').length);
      giantPeak=Math.max(giantPeak,document.querySelectorAll('.fx-special-number.cancel').length);
      shardPeak=Math.max(shardPeak,document.querySelectorAll('.fx-local-status.cancel .fx-local-shard').length);
    });
    observer.observe(document.body,{childList:true,subtree:true});
    await window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
      number:'8641',kind:'cancel',fromStatus:'waiting',toStatus:'canceled',element:card,
    });
    observer.disconnect();
    const diag=fx.diagnostics();
    return{
      active:diag.choreography.active,
      last:diag.choreography.last,
      characterPeak,localPeak,giantPeak,shardPeak,
      leftovers:document.querySelectorAll('.fx-special-number,.fx-pachinko-burst,.fx-local-status,.fx-card-ghost,.fx-foreground-shard,.fx-impact-flash,.pc-sprite').length,
      phaseAttr:document.documentElement.hasAttribute('data-board-choreo-phase'),
    };
  });
  const phases=result.last.history.map(x=>x.phase);
  const owners=result.last.history.map(x=>x.attention).filter(Boolean);
  expect(result.active).toBeNull();
  expect(result.phaseAttr).toBe(false);
  expect(result.characterPeak).toBe(0);
  expect(result.localPeak).toBeGreaterThan(0);
  expect(result.giantPeak).toBe(0);
  expect(result.shardPeak).toBeGreaterThan(0);
  expect(result.leftovers).toBe(0);
  expect(phases).toEqual(expect.arrayContaining(['impact','aftermath','end']));
  expect(phases.indexOf('impact')).toBeLessThan(phases.indexOf('aftermath'));
  expect(owners.every(x=>x==='TARGET')).toBe(true);
});

test('character and source effects participate in choreography visual budgets', async () => {
  const character=fs.readFileSync('miniapp-v2/develop/board/board-character-events.js','utf8');
  const source=fs.readFileSync('miniapp-v2/develop/board/board-source-effects.js','utf8');
  const animations=fs.readFileSync('miniapp-v2/develop/board/board-animations.js','utf8');
  expect(character).toContain("M.requestVisual(channel,{priority})");
  expect(source).toContain("M.requestVisual(channel,{priority})");
  expect(animations).not.toContain("M.requestVisual('typography',{priority:'primary'})");
  expect(animations).toContain("M.requestVisual('foreground',{priority:'secondary'})");
  expect(animations).toContain("choreoPhase('impact','NUMBER'");
  expect(animations).not.toContain("choreoPhase('reaction','CHIRU')");
  expect(animations).not.toContain("choreoPhase('action','POMPON')");
});

test('CALL GUIDED HOLD and CANCEL never use POMPON or CHIRU and preserve the real number list', async ({ page }) => {
  test.setTimeout(20000);
  await installBoard(page,[payload([
    {number:'8650',state:'waiting',order:1},
    {number:'8651',state:'waiting',order:2},
  ])]);
  const result=await page.evaluate(async()=>{
    const fx=window.ASOBOON_BOARD_EFFECTS;
    const anim=window.ASOBOON_BOARD_ANIMATIONS;
    fx.setSlowdown(0.04,{persistValue:false});
    let characterPeak=0,numberPeak=0,burstPeak=0;
    const observer=new MutationObserver(()=>{
      characterPeak=Math.max(characterPeak,document.querySelectorAll('.pc-character').length);
      numberPeak=Math.max(numberPeak,document.querySelectorAll('.fx-special-number').length);
      burstPeak=Math.max(burstPeak,document.querySelectorAll('.fx-pachinko-burst').length);
    });
    observer.observe(document.body,{childList:true,subtree:true});
    const card=document.querySelector('#queueGrid .queue-card');
    for(const kind of ['call','guided','hold','cancel']){
      await anim.playStatusAnimation({
        number:'8650',
        kind,
        fromStatus:'waiting',
        toStatus:kind==='call'?'calling':kind==='guided'?'done':kind==='hold'?'hold':'canceled',
        element:card,
      });
    }
    observer.disconnect();
    return{
      characterPeak,numberPeak,burstPeak,
      numbers:[...document.querySelectorAll('#queueGrid .queue-number')].map(x=>x.textContent.trim()),
      leftovers:document.querySelectorAll('.fx-special-number,.fx-pachinko-burst,.pc-character').length,
      wordPeak:document.querySelectorAll('.fx-onomatopoeia,.fx-special-number-kicker,.fx-special-number-status').length,
    };
  });
  expect(result.characterPeak).toBe(0);
  expect(result.numberPeak).toBeGreaterThan(0);
  expect(result.burstPeak).toBeGreaterThan(0);
  expect(result.numbers).toEqual(['8650','8651']);
  expect(result.leftovers).toBe(0);
  expect(result.wordPeak).toBe(0);
});

test('face-safe placement, target-aware gaze and CALL edge exits are active behavior', async ({ page }) => {
  test.setTimeout(15000);
  await installBoard(page,[payload([{number:'8640',state:'waiting',order:1}])]);
  await expect(page.locator('#queueGrid .queue-card')).toHaveCount(1);
  const result=await page.evaluate(async()=>{
    const fx=window.ASOBOON_BOARD_EFFECTS;
    const chars=window.ASOBOON_BOARD_CHARACTER_EVENTS;
    const assets=window.ASOBOON_BOARD_CHARACTER_ASSETS;
    fx.setSlowdown(0.03,{persistValue:false});
    chars.resetForTest();
    const card=document.querySelector('#queueGrid .queue-card');
    const r=card.getBoundingClientRect();
    const rect={left:r.left,top:r.top,width:r.width,height:r.height,right:r.right,bottom:r.bottom};
    await chars.playStatusAccent('cancel',{rect});
    await chars.playCallDelivery({number:'8640',rect});
    return{
      diagnostics:chars.getDiagnostics(),
      meta:assets.CHARACTER_META,
      recipes:chars.sceneRecipes,
      leftovers:document.querySelectorAll('.pc-sprite,.pc-effect').length,
    };
  });
  expect(result.diagnostics.faceSafeAdjustments).toBeGreaterThan(0);
  expect(result.diagnostics.gazeResolved).toBeGreaterThan(0);
  expect(result.meta.pompon_dash.nativeFacing).toBe('right');
  expect(result.meta.pompon_dash.flipSafe).toBe(true);
  expect(result.meta.chiru_retort.gazePolicy).toBe('target-aware');
  expect(result.recipes.POMPON_BRAKE_FAIL.faceSafeDuringReaction).toBe(true);
  expect(result.recipes.POMPON_BRAKE_FAIL.facingPolicy).toBe('target-aware-when-directional');
  expect(result.recipes.POMPON_BRAKE_FAIL.exitGrammar).toBe('edge-or-occlusion');
  expect(result.leftovers).toBe(0);

  const code=fs.readFileSync('miniapp-v2/develop/board/board-character-events.js','utf8');
  const start=code.indexOf('async function callDelivery');
  const end=code.indexOf('const PLAYERS=Object.freeze',start);
  const call=code.slice(start,end);
  expect(call).not.toContain('hide(p)');
  expect(call).toContain("p.dataset.pcLookTarget='CHIRU'");
  expect(call).toContain('pExitX');
  expect(call).toContain('cExitX');
});

test('character scenes enforce one visible POMPON and one visible CHIRU unless explicitly represented by one DUO sprite', async ({ page }) => {
  await installBoard(page, [payload([{ number:'8651', state:'waiting', order:1 }])]);
  const state=await page.evaluate(() => window.ASOBOON_BOARD_CHARACTER_EVENTS.getDiagnostics());
  expect(state.characterContinuity).toBe('single-instance-per-character');
  const code=fs.readFileSync('miniapp-v2/develop/board/board-character-events.js','utf8');
  expect(code).toContain("if(owner==='DUO')");
  expect(code).toContain('suppressVisibleCharacter(state.POMPON)');
  expect(code).toContain('suppressVisibleCharacter(state.CHIRU)');
  expect(code).toContain('suppressVisibleCharacter(state[owner])');
});


test('all 23 character idle patterns play, clean up, and preserve ticket data', async ({ page }) => {
  test.setTimeout(30000);
  const h = await installBoard(page, [payload([
    { number:'8251', state:'waiting', order:1 },
    { number:'8252', state:'calling', order:2 },
    { number:'8253', state:'hold', order:3 },
  ])]);
  await page.evaluate(() => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.015,{persistValue:false});
    window.ASOBOON_BOARD_CHARACTER_EVENTS.resetForTest();
  });
  const ids=await page.evaluate(() => window.ASOBOON_BOARD_CHARACTER_EVENTS.events.map(x=>x.id));
  expect(ids).toHaveLength(23);
  for(const id of ids){
    const result=await page.evaluate(async eventId=>{
      const fx=window.ASOBOON_BOARD_EFFECTS;
      fx.resetPerformanceBaseline();
      const played=await window.ASOBOON_BOARD_CHARACTER_EVENTS.playEventForTest(eventId);
      return{
        played,
        runtime:fx.diagnostics(),
        numbers:[...document.querySelectorAll('#queueGrid .queue-number')].map(x=>x.textContent.trim()),
        tempNodes:document.querySelectorAll('.pc-sprite,.pc-giant-ball').length,
      };
    },id);
    expect(result.played.played,id).toBe(true);
    expect(result.runtime.activeScopes,id).toBe(0);
    expect(result.runtime.domDeltaPeak,id).toBeLessThanOrEqual(20);
    expect(result.tempNodes,id).toBe(0);
    expect(result.numbers,id).toEqual(['8251','8252','8253']);
  }
  expect(h.pageErrors).toEqual([]);
});

test('all six source effect patterns play and clean up', async ({ page }) => {
  await installBoard(page, [payload([{ number:'8261', state:'waiting', order:1 }])]);
  await page.evaluate(() => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.02,{persistValue:false});
    window.ASOBOON_BOARD_SOURCE_EFFECTS.resetForTest();
  });
  const ids=await page.evaluate(() => [...window.ASOBOON_BOARD_SOURCE_EFFECTS.events]);
  expect(ids).toHaveLength(6);
  for(const id of ids){
    const result=await page.evaluate(async eventId=>{
      const played=await window.ASOBOON_BOARD_SOURCE_EFFECTS.play(eventId);
      return{
        played,
        running:window.ASOBOON_BOARD_SOURCE_EFFECTS.getDiagnostics().running,
        tempNodes:document.querySelectorAll('.pc-effect').length,
        scopes:window.ASOBOON_BOARD_EFFECTS.diagnostics().activeScopes,
      };
    },id);
    expect(result.played.played,id).toBe(true);
    expect(result.running,id).toBe(false);
    expect(result.tempNodes,id).toBe(0);
    expect(result.scopes,id).toBe(0);
  }
});


test('fourth-wall pack atlases are present and bounded for kiosk use', async () => {
  const files=[
    ['fw-cracks-atlas.webp',900000],
    ['fw-frames-atlas.webp',1100000],
    ['fw-shards-atlas.webp',900000],
    ['fw-impacts-atlas.webp',1100000],
    ['fw-pompon-atlas.webp',800000],
    ['fw-duo-atlas.webp',850000],
  ];
  for(const [name,max] of files){
    const stat=fs.statSync('miniapp-v2/develop/board/assets/'+name);
    expect(stat.size,name).toBeGreaterThan(20000);
    expect(stat.size,name).toBeLessThan(max);
  }
});

test('all 20 fourth-wall patterns play, clean up and preserve ticket data', async ({ page }) => {
  test.setTimeout(30000);
  const h=await installBoard(page,[payload([
    { number:'8701', state:'waiting', order:1 },
    { number:'8702', state:'calling', order:2 },
    { number:'8703', state:'hold', order:3 },
  ])]);
  await page.evaluate(() => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.012,{persistValue:false});
    window.ASOBOON_BOARD_FOURTH_WALL_EVENTS.resetForTest();
  });
  const ids=await page.evaluate(() => window.ASOBOON_BOARD_FOURTH_WALL_EVENTS.events.map(x=>x.id));
  expect(ids).toHaveLength(20);
  for(const id of ids){
    const result=await page.evaluate(async eventId=>{
      const fx=window.ASOBOON_BOARD_EFFECTS;
      fx.resetPerformanceBaseline();
      const played=await window.ASOBOON_BOARD_FOURTH_WALL_EVENTS.playEventForTest(eventId);
      return{
        played,
        running:window.ASOBOON_BOARD_FOURTH_WALL_EVENTS.getDiagnostics().running,
        runtime:fx.diagnostics(),
        numbers:[...document.querySelectorAll('#queueGrid .queue-number')].map(x=>x.textContent.trim()),
        nodes:document.querySelectorAll('.fw-sprite').length,
      };
    },id);
    expect(result.played.played,id).toBe(true);
    expect(result.running,id).toBe(false);
    expect(result.runtime.activeScopes,id).toBe(0);
    expect(result.runtime.domDeltaPeak,id).toBeLessThanOrEqual(20);
    expect(result.nodes,id).toBe(0);
    expect(result.numbers,id).toEqual(['8701','8702','8703']);
  }
  expect(h.pageErrors).toEqual([]);
});

test('real data change immediately interrupts fourth-wall breakout and leaves no fragments', async ({ page }) => {
  await installBoard(page,[payload([{number:'8711',state:'waiting',order:1}])]);
  await page.evaluate(() => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(0.5,{persistValue:false});
    window.ASOBOON_BOARD_FOURTH_WALL_EVENTS.resetForTest();
    window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.resetForTest();
    void window.ASOBOON_BOARD_FOURTH_WALL_EVENTS.play('FW_DUO_SHARED_BREAK');
  });
  await expect.poll(async()=>page.evaluate(()=>window.ASOBOON_BOARD_FOURTH_WALL_EVENTS.getDiagnostics().running)).toBe(true);
  await page.evaluate(()=>window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.onRealChange());
  await expect.poll(async()=>page.evaluate(()=>window.ASOBOON_BOARD_FOURTH_WALL_EVENTS.getDiagnostics().running)).toBe(false);
  await expect(page.locator('.fw-sprite')).toHaveCount(0);
});

test('show director spaces jackpot scenes while fourth-wall pack remains source-only', async ({ page }) => {
  await installBoard(page,[payload([{number:'8721',state:'waiting',order:1}])]);
  const state=await page.evaluate(()=>({
    director:window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.getConfig(),
    diagnostics:window.ASOBOON_BOARD_ENTERTAINMENT_DIRECTOR.getDiagnostics(),
    fourth:window.ASOBOON_BOARD_FOURTH_WALL_EVENTS.getDiagnostics(),
    assets:window.ASOBOON_BOARD_FOURTH_WALL_ASSETS.diagnostics(),
  }));
  expect(state.director.MEGA_MIN_MS).toBe(90000);
  expect(state.director.CHARACTER_FORCE_AFTER_MS).toBe(25000);
  expect(state.director.MAX_PURE_FX_IN_ROW).toBe(1);
  expect(state.director.arcs.FOURTH_WALL_MYSTERY.beats).toBe(11);
  expect(state.diagnostics.scheduler).toBe('show-director-v1');
  expect(state.fourth.events).toHaveLength(20);
  expect(state.assets.totalImplementationAssets).toBe(80);
  expect(state.assets.source).toBe('fourth_wall_implementation_pack_v1');
});


// ---------------------------------------------------------------------------
// v14-safe: CALL timing, identity stability, long-running cleanup, waiting show.
// ---------------------------------------------------------------------------
async function scrubCallReadableWindow(page, numbers) {
  return page.evaluate(async numbers => {
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(1,{persistValue:false});
    const play=window.ASOBOON_BOARD_ANIMATIONS.playStatusAnimation({
      numbers,number:numbers[0],kind:'call',fromStatus:'waiting',toStatus:'calling',
    });
    const root=document.querySelector('.fx-special-number.call');
    const group=root.querySelector('.fx-call-group');
    const owned=[...root.getAnimations({subtree:true})];
    owned.forEach(a=>a.pause());
    const total=Math.max(...owned.map(a=>Number(a.effect.getComputedTiming().endTime)||0));
    const readableAt=t=>{
      owned.forEach(a=>{a.currentTime=t});
      const rs=getComputedStyle(root),gs=getComputedStyle(group);
      const opacity=Number(rs.opacity)*Number(gs.opacity);
      const m=gs.transform==='none'?[1,0,0,1,0,0]:gs.transform.match(/matrix\(([^)]+)\)/)[1].split(',').map(Number);
      const scale=Math.hypot(m[0],m[1]);
      const still=Math.abs(scale-1)<=.02&&Math.abs(m[1])<=.002&&Math.abs(m[4])<=1&&Math.abs(m[5])<=1;
      return{opacity,readable:opacity>=.98&&still};
    };
    let best={from:0,to:0},run=null;
    for(let t=0;t<=total;t+=20){
      if(readableAt(t).readable){
        run=run?{from:run.from,to:t}:{from:t,to:t};
        if(run.to-run.from>best.to-best.from)best=run;
      }else run=null;
    }
    const anticipation=readableAt(200).opacity;
    owned.forEach(a=>a.finish());
    await Promise.race([play,new Promise(r=>setTimeout(r,4000))]);
    return{total,readableFrom:best.from,readableMs:best.to-best.from,anticipation};
  }, numbers);
}

test('CALL real readable window matches the declared wall-clock contract', async ({ page }) => {
  test.setTimeout(40000);
  await page.setViewportSize({width:1080,height:1920});
  await installBoard(page,[payload([{number:'2501',state:'waiting',order:1}])]);

  const single=await scrubCallReadableWindow(page,['2501']);
  expect(single.total).toBe(5800);
  expect(single.readableMs).toBeGreaterThanOrEqual(3600);
  expect(single.readableFrom).toBeLessThanOrEqual(1060);
  expect(single.anticipation).toBeLessThan(.05);

  const capped=await scrubCallReadableWindow(page,['2501','2502','2503','2504']);
  expect(capped.total).toBe(5800);
  expect(capped.readableMs).toBeGreaterThanOrEqual(3600);
  expect(capped.readableFrom).toBeLessThanOrEqual(1060);
});

test('order-only rekey never replays an existing CALL', async ({ page }) => {
  test.setTimeout(20000);
  const board=await installBoard(page,[
    payload([{number:'7101',state:'waiting',order:1},{number:'7102',state:'calling',order:2},{number:'7103',state:'waiting',order:3}]),
    payload([{number:'7102',state:'calling',order:1},{number:'7103',state:'waiting',order:2}]),
    payload([{number:'7102',state:'calling',order:1},{number:'7103',state:'calling',order:2}]),
  ]);

  board.next();await board.refresh();
  let d=await diagnostics(page);
  expect(d.played).toBe(0);
  expect(d.queuedNow).toBe(0);
  expect(d.rekeyedRows).toBeGreaterThanOrEqual(1);
  await expect(page.locator('.fx-special-number')).toHaveCount(0);

  board.next();await board.refresh();
  await expect.poll(async()=>(await diagnostics(page)).played,{timeout:4000}).toBe(1);
  d=await diagnostics(page);
  expect(d.lastEvent.kind).toBe('call');
  expect(d.lastEvent.numbers).toEqual(['7103']);
  expect(board.pageErrors).toEqual([]);
});

test('waiting show v2 plays a large gag and yields immediately to real CALL data', async ({ page }) => {
  test.setTimeout(30000);
  await page.setViewportSize({width:1080,height:1920});
  const board=await installBoard(page,[
    payload([{number:'9101',state:'waiting',order:1},{number:'9102',state:'waiting',order:2}]),
    payload([{number:'9101',state:'calling',order:1},{number:'9102',state:'waiting',order:2}]),
  ]);
  const show=await page.evaluate(()=>({gags:window.ASOBOON_BOARD_SHOW.gags,diag:window.ASOBOON_BOARD_SHOW.getDiagnostics()}));
  expect(show.gags).toEqual(['dash','peek','smash','ball','drop','duo','paw']);
  expect(show.diag.played).toBe(0);

  await page.evaluate(()=>{
    window.ASOBOON_BOARD_EFFECTS.setSlowdown(.2,{persistValue:false});
    window.__show=window.ASOBOON_BOARD_SHOW.play('smash');
  });
  await expect.poll(async()=>page.evaluate(()=>Math.max(0,...[...document.querySelectorAll('.show-actor')].map(el=>el.getBoundingClientRect().width))/innerWidth),{timeout:6000}).toBeGreaterThanOrEqual(.5);

  board.next();await board.refresh();
  await expect(page.locator('.show-actor')).toHaveCount(0);
  await expect.poll(async()=>(await diagnostics(page)).played,{timeout:6000}).toBe(1);
  const after=await page.evaluate(()=>window.ASOBOON_BOARD_SHOW.getDiagnostics());
  expect(after.aborted).toBeGreaterThanOrEqual(1);
  expect(after.playing).toBe('');
  expect(board.pageErrors).toEqual([]);
});

test('releaseAnimation is exported and CALL interruption leaves no owned FX nodes', async ({ page }) => {
  test.setTimeout(25000);
  await installBoard(page,[payload([{number:'6001',state:'waiting',order:1}])]);
  expect(await page.evaluate(()=>typeof window.ASOBOON_BOARD_EFFECTS.releaseAnimation)).toBe('function');

  await page.evaluate(async()=>{
    const A=window.ASOBOON_BOARD_ANIMATIONS;
    const rows=Array.from({length:5},(_,i)=>({number:String(6100+i),state:'waiting',order:i+1}));
    A.resetForTest();
    A.observe({slotKey:'interrupt',rows:gridSafe(rows),grid:null});
    function gridSafe(v){return v.map(r=>({...r}))}
    for(let i=0;i<4;i++){
      rows[i]={...rows[i],state:'calling'};
      A.observe({slotKey:'interrupt',rows:gridSafe(rows),grid:null});
      await new Promise(r=>setTimeout(r,50));
    }
  });
  await expect.poll(async()=>(await diagnostics(page)).running,{timeout:8000}).toBe(0);
  await expect(page.locator('.fx-special-number,.fx-call-charge,.fx-status-finale,.fx-impact-flash,.fx-pachinko-burst,.fx-status-signature,.fx-special-screen')).toHaveCount(0);
  expect(await page.evaluate(()=>getComputedStyle(document.querySelector('.board')).transform)).toBe('none');
});

test('idle announcements load all clips, preempt on a real CALL, and stop when closed', async ({page}) => {
  test.setTimeout(45000);
  await page.addInitScript(()=>{
    const real=window.setTimeout.bind(window);
    window.setTimeout=(f,ms,...args)=>real(f,f.name==='tickAnnouncement'&&ms>=10000&&ms<=60000?600:ms,...args);
  });
  const h=await installBoard(page,[payload([{number:'2215',state:'waiting',order:1}]),payload([{number:'2215',state:'calling',order:1}]),payload([],{businessType:'休館'})],{fixedIso:'2026-09-19T00:45:00.000Z'});
  await page.locator('.brand-mark').click();
  const voice=()=>page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics());
  await expect.poll(async()=> (await voice()).announcementReady).toBe(true);
  await expect.poll(async()=> (await voice()).announcementPlaying).toBe(true);
  expect((await voice()).gain).toBe(2);
  expect((await voice()).minGap).toBe(10000);
  expect((await voice()).maxGap).toBe(20000);
  h.next();await h.refresh();
  await expect.poll(async()=> (await voice()).announcementInterrupted).toBeGreaterThan(0);
  expect((await voice()).announcementPlaying).toBe(false);
  await expect.poll(async()=> (await voice()).started).toBe(1);
  await expect.poll(async()=> (await voice()).completed,{timeout:25000}).toBe(1);
  h.next();await h.refresh();
  await expect.poll(async()=> (await voice()).announcementAllowed).toBe(false);
  expect((await voice()).announcementPlaying).toBe(false);
  expect(h.pageErrors).toEqual([]);
});


test('audio status with autoplay blocked by Chrome shows manual permission after interaction',async({playwright},testInfo)=>{
  const browser=await playwright.chromium.launch({channel:testInfo.project.use.channel,args:['--autoplay-policy=document-user-activation-required']});
  try{
    const page=await browser.newPage();
    await installBoard(page,[payload([])]);
    const status=page.locator('#boardAudioStatus');
    await expect(status).toHaveText('音声停止中');
    await expect(status).toHaveAttribute('data-state','blocked');
    await expect(page.locator('#callVoiceToggle')).toHaveCount(0);
    await page.locator('.brand-mark').click();
    await expect(status).toHaveText('手動許可済み');
    await expect(status).toHaveAttribute('data-state','manual');
    expect(await page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().state)).toBe('running');
    expect(await page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().automaticStart)).toBe(false);
  }finally{await browser.close()}
});

test('audio status with autoplay allowed by Chrome verifies automatic playback after reload',async({playwright},testInfo)=>{
  const browser=await playwright.chromium.launch({channel:testInfo.project.use.channel,args:['--autoplay-policy=no-user-gesture-required']});
  try{
    const page=await browser.newPage();
    await installBoard(page,[payload([])]);
    const status=page.locator('#boardAudioStatus');
    await expect(status).toHaveText('自動再生 ON');
    await expect(status).toHaveAttribute('data-state','auto');
    expect(await page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().automaticStart)).toBe(true);
    expect(await page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().state)).toBe('running');
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(status).toHaveText('自動再生 ON');
    expect(await page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().automaticStart)).toBe(true);
    expect(await page.evaluate(()=>window.ASOBOON_BOARD_CALL_VOICE.diagnostics().gain)).toBe(2);
  }finally{await browser.close()}
});


test('weekend announcement windows include pre-entry and preserve weekday and boundaries',async({page})=>{
  await installBoard(page,[payload([])]);
  const result=await page.evaluate(()=>{
    const f=window.ASOBOON_CALL_BOARD_TEST.announcementTiming;
    const times=['09:44:59','09:45:00','09:59:59','10:29:59','10:30:00','12:14:59','12:15:00','12:59:59','13:00:00','14:44:59','14:45:00','15:29:59','15:30:00'];
    const time=t=>new Date('2026-12-13T'+t+'+09:00');
    return {weekend:times.map(t=>f(time(t),'土日祝日')),alias:f(time('09:45:00'),'土日祝'),weekday:['平日','月曜','平日特定日'].map(type=>[f(time('09:45:00'),type),f(time('12:15:00'),type)])};
  });
  expect(result.weekend.map(x=>x.fast)).toEqual([false,true,true,true,false,false,true,true,false,false,true,true,false]);
  expect(result.weekend.map(x=>x.enabled)).toEqual([false,...Array(12).fill(true)]);
  expect(result.alias).toEqual({enabled:true,fast:true});
  for(const day of result.weekday)expect(day).toEqual([{enabled:false,fast:false},{enabled:true,fast:false}]);
});
