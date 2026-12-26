import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {Miniflare} from 'miniflare';
const {chromium}=await import(process.env.BINGO_PLAYWRIGHT_MODULE||'playwright');
const OP='http://127.0.0.1:8822',PUB='http://127.0.0.1:8823';
const day=new Date(Date.now()+9*3600*1000).toISOString().slice(0,10),HOST='isolated-host-key-never-production-1234567890',MON='isolated-monitor-key-never-production-1234567890';
const html=fs.readFileSync('public/index.html','utf8').replace('https://asoboon-bingo-v3-production.asoboon425.workers.dev',OP);
const web=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(html)});
const mf=new Miniflare({host:'127.0.0.1',port:8822,modules:true,scriptPath:'src/worker.mjs',modulesRules:[{type:'ESModule',include:['**/*.mjs']}],compatibilityDate:process.env.BINGO_TEST_COMPAT_DATE||'2026-07-30',durableObjects:{GAMES:{className:'BingoGame',useSQLite:true}},serviceBindings:{ASSETS:async()=>new Response(html,{headers:{'Content-Type':'text/html'}})},outboundService:async req=>new URL(req.url).origin==='https://api.line.me'?Response.json({iss:'https://access.line.me',sub:'U'+'b'.repeat(32),aud:'2009884613',exp:Math.floor(Date.now()/1000)+3600}):new Response('blocked',{status:403}),bindings:{MODE:'PROD',LIVE_ENABLED:'true',PUBLIC_ORIGIN:PUB,OPERATOR_ORIGIN:OP,SESSION_SECRET:'isolated-session-secret-1234567890',HOST_ACCESS_SECRET:HOST,MONITOR_ACCESS_SECRET:MON,LIFF_CHANNEL_ID:'2009884613',GAME_HTTP_CAP:'3500'}});
let browser;
try {
 await mf.ready;await new Promise((resolve,reject)=>web.listen(8823,'127.0.0.1',resolve).on('error',reject));
 browser=await chromium.launch({...(process.env.BINGO_CHROME_PATH?{executablePath:process.env.BINGO_CHROME_PATH}:{}),headless:true,args:['--no-proxy-server']});
 const ctx=await browser.newContext({viewport:{width:375,height:812}});
 await ctx.route('https://static.line-scdn.net/**',r=>r.fulfill({contentType:'application/javascript',body:"window.liff={init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>'synthetic-line-token-1234567890'}"}));
 const host=await ctx.newPage(),customer=await ctx.newPage(),waiter=await ctx.newPage();ctx.setDefaultTimeout(7000);
 for(const p of [host,customer,waiter]){p.on('console',e=>console.log('CONSOLE',e.text()));p.on('pageerror',e=>console.error('PAGEERR',e.message));p.on('requestfailed',r=>console.error('FAILED',r.url(),r.failure()));p.on('response',r=>{if(r.url().includes('/api/'))console.log('RESP',r.status(),r.url())});p.on('websocket',w=>{console.log('WS',w.url());w.on('socketerror',e=>console.log('WS ERR',e));w.on('framereceived',f=>console.log('FRAME',String(f.payload).slice(0,200)))})}
 host.on('dialog',d=>d.accept());
 const wait=async(p,selector,enabled=true)=>{console.log('WAIT',selector,enabled);try{await p.waitForFunction(([q,en])=>{const el=document.querySelector(q);return el&&!el.hidden&&el.disabled===!en},[selector,enabled],{timeout:7000})}catch(e){console.log('STATUS',await p.locator('#statusLine').textContent());throw e}};
 const countFetch=[];customer.on('request',r=>{if(r.url().includes('/api/'))countFetch.push(r.url())});
 await customer.goto(PUB+'/asoboon-stamp/miniapp-v2/production/bingo/');await waiter.goto(PUB+'/asoboon-stamp/miniapp-v2/production/bingo/');
 await wait(customer,'#enter',false);
 // Simulate the browser visibility event; real WebSocket closes and reconnects only on foreground.
 await customer.waitForFunction(()=>document.querySelector('#statusLine').textContent.includes('開催状況を受信中'),null,{timeout:7000});
 let wsAttempts=0;customer.on('websocket',()=>wsAttempts++);
 await customer.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))});
 await customer.waitForTimeout(1500);assert.equal(wsAttempts,0);
 await customer.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'))});
 await customer.waitForFunction(()=>document.querySelector('#statusLine').textContent.includes('開催状況を受信中'),null,{timeout:7000});assert.equal(wsAttempts,1);
 await customer.screenshot({path:'/tmp/bingo-lobby-wait.png'});assert.equal(await customer.locator('#enter').textContent(),'開催準備中');
 await host.goto(OP+'/host');await host.locator('#operatorSecret').fill(HOST);await host.locator('#authBtn').click();await wait(host,'#lease');await host.locator('#lease').click();await wait(host,'#open');await host.locator('#open').click();
 await wait(customer,'#enter');await wait(waiter,'#enter');await customer.screenshot({path:'/tmp/bingo-lobby-open.png'});assert.equal(await customer.locator('#enter').textContent(),'参加する');assert.equal(countFetch.length,1,'one HTTP calendar call before customer participation');const waitHttp=countFetch.length;
 await customer.locator('#enter').click();await customer.locator('#cardGrid button').first().waitFor();assert.equal(await customer.locator('#cardGrid button').count(),25);
 await host.locator('#start').click();await wait(host,'#draw');await wait(waiter,'#enter',false);await host.locator('#draw').click();await host.waitForFunction(()=>document.querySelector('#drawCount').textContent==='1');
 await host.locator('#pauseGame').click();await wait(host,'#resumeGame');await wait(host,'#draw',false);await host.locator('#resumeGame').click();await wait(host,'#draw');await host.locator('#end').click();
 await waiter.waitForFunction(day=>document.querySelector('#game').textContent===day+'-2',day);await wait(waiter,'#enter',false);
 await host.locator('#nextGame').click();await wait(host,'#open');await host.locator('#open').click();await wait(waiter,'#enter');await waiter.screenshot({path:'/tmp/bingo-next-reception.png'});
 assert.equal(await customer.locator('#game').textContent(),day+'-1');assert.equal(await customer.locator('#cardGrid button').count(),25);assert.equal(await waiter.locator('#game').textContent(),day+'-2');
 await host.screenshot({path:'/tmp/bingo-staff-lifecycle.png'});
 console.log(JSON.stringify({pass:true,customer_wait_realtime:true,hidden_event_no_reconnect_foreground_one_reconnect:true,staff_open_join_start_pause_resume_end_next:true,old_card_preserved:true,waiting_http_calls:waitHttp,after_join_http_calls:countFetch.length,production_changes:0}));
}finally{await browser?.close();web.close();await mf.dispose()}
