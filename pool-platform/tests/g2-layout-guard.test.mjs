// The G2 layout checks (C2, P1) as the owner's windows meet them, in real Chromium: a browser zoom other than 100%, and
// Netlify's HUD (#nl-hud-frame) put into the page by the host. Found on hosted staging on 2026-11-29: 375, 390 and
// 430 CSS px were laid out at 416, 433 and 477 (the window was zoomed to 90%), and the HUD reached past the screen.
//   - A real 90% zoom (headed Chromium, the zoom stored in the profile as a key press would store it) gives exactly those
//     widths, and viewportProblem names it; at 100% it finds nothing. Needs a display (xvfb-run on Linux).
//   - Under the pages' own Content-Security-Policy (style-src 'self'), hideHostOverlays hides the HUD and nothing else: the
//     HUD's overflow is gone, an application element that overflows is still reported, a wrapper that also holds a part of
//     the page stays, and restoreHostOverlays puts the HUD back as it was. No CSP violation.
//
// Opt-in, like host-login-browser.test.mjs:
//   POOL_PLATFORM_TEST_BROWSER=1 NODE_PATH=<playwright's node_modules> xvfb-run -a node --test tests/g2-layout-guard.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import test,{after,before,describe} from 'node:test';
import {pageLayoutProblems} from './e2e/final-results-page.mjs';
import {hideHostOverlays,restoreHostOverlays,viewportProblem} from './e2e/workspace-acceptance-core.mjs';

const ENABLED=process.env.POOL_PLATFORM_TEST_BROWSER==='1';
const CSP="default-src 'self'; script-src 'self'; style-src 'self'; frame-src 'self'; img-src 'self'";
const CSS=`*{box-sizing:border-box}body{margin:0;font:16px system-ui}main{padding:16px}.card{border:1px solid #ccc;padding:12px;max-width:100%}
.card.wide{width:600px;max-width:none}.hud-host{background:#eee}`;
// The host's script: a frame wider than any phone, appended to the body (as Netlify's HUD is), optionally in a wrapper that
// also holds a part of the page.
const HUD=`addEventListener('DOMContentLoaded',()=>{
  const frame=document.createElement('iframe');frame.id='nl-hud-frame';
  frame.style.display='block';frame.style.width='1600px';frame.style.height='40px';frame.style.border='0';
  const box=document.createElement('div');box.className='hud-host';box.append(frame);
  if(document.body.dataset.shared){const p=document.createElement('p');p.id='alsoHere';p.textContent='Part of the page';box.append(p)}
  if(document.body.dataset.text)box.append('Text of the page');
  document.body.append(box);
});`;
const page=(body,shared=false,text=false)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>layout guard</title><link rel="stylesheet" href="/app.css"><script src="/hud.js"></script></head><body${shared?' data-shared="1"':''}${text?' data-text="1"':''}><main>${body}</main></body></html>`;
const ROUTES={'/app.html':['text/html',page('<div class="card">A fluid card of the application</div>')],
  '/wide.html':['text/html',page('<div class="card wide" id="tooWide">An application card that is too wide</div>')],
  '/shared.html':['text/html',page('<div class="card">A fluid card</div>',true)],
  '/text.html':['text/html',page('<div class="card">A fluid card</div>',false,true)],
  '/plain.html':['text/html','<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"><main>plain</main>'],
  '/app.css':['text/css',CSS],'/hud.js':['text/javascript',HUD]};

describe('G2 layout checks in real Chromium',{skip:ENABLED?false:'opt-in: POOL_PLATFORM_TEST_BROWSER=1'},()=>{
  let server,origin,playwright,browser;
  before(async()=>{
    playwright=createRequire(import.meta.url)('playwright');
    server=http.createServer((request,response)=>{
      const route=ROUTES[new URL(request.url,'http://x').pathname];
      if(!route){response.writeHead(404).end();return}
      response.writeHead(200,{'content-type':`${route[0]}; charset=utf-8`,'content-security-policy':CSP,'cache-control':'no-store'});
      response.end(route[1]);
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    origin=`http://127.0.0.1:${server.address().port}`;
    browser=await playwright.chromium.launch();
  });
  after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve))});

  const open=async(file,width=375)=>{
    const context=await browser.newContext({viewport:{width,height:800},deviceScaleFactor:1});
    const tab=await context.newPage();
    const violations=[];
    tab.on('console',message=>{if(/content security policy|refused to/i.test(message.text()))violations.push(message.text())});
    await tab.goto(`${origin}${file}`);
    await tab.locator('#nl-hud-frame').waitFor({state:'attached'});
    return{tab,context,violations};
  };

  test("the HUD's overflow is left out while measuring, and only the HUD",async()=>{
    const {tab,context,violations}=await open('/app.html');
    try{
      const before=await pageLayoutProblems(tab,375);
      assert.ok(before.some(p=>/the page is 1\d{3}px wide and scrolls sideways/.test(p)),before.join('; '));
      assert.ok(before.some(p=>/^#nl-hud-frame reaches past the screen/.test(p)),before.join('; '));
      const found=await hideHostOverlays(tab);
      assert.deepEqual(found.map(f=>[f.selector,f.tag,f.outside,f.wrapped]),[['#nl-hud-frame','iframe',true,true]]);
      assert.deepEqual(await pageLayoutProblems(tab,375),[],'with the HUD hidden the page fits');
      await restoreHostOverlays(tab);
      assert.deepEqual(await tab.evaluate(()=>[document.querySelector('.hud-host').style.display,document.querySelectorAll('[data-g2-host-overlay]').length]),['',0]);
      assert.deepEqual(await pageLayoutProblems(tab,375),before,'restored as it was');
      assert.deepEqual(violations,[],'hiding needs no inline style the policy forbids');
    }finally{await context.close()}
  });

  test('an application element that overflows is still reported while the HUD is hidden',async()=>{
    const {tab,context}=await open('/wide.html');
    try{
      await hideHostOverlays(tab);
      const problems=await pageLayoutProblems(tab,375);
      assert.ok(problems.some(p=>/the page is \d+px wide and scrolls sideways/.test(p)),problems.join('; '));
      assert.ok(problems.some(p=>p.startsWith('#tooWide reaches past the screen')),problems.join('; '));
      assert.ok(!problems.some(p=>p.includes('nl-hud-frame')));
    }finally{await context.close()}
  });

  test('a wrapper that also holds a part of the page is not hidden: only the frame is',async()=>{
    const {tab,context}=await open('/shared.html');
    try{
      const [found]=await hideHostOverlays(tab);
      assert.equal(found.wrapped,false);
      assert.equal(await tab.locator('#alsoHere').isVisible(),true);
      assert.equal(await tab.locator('#nl-hud-frame').isVisible(),false);
      await restoreHostOverlays(tab);
      assert.equal(await tab.locator('#nl-hud-frame').isVisible(),true);
    }finally{await context.close()}
  });

  test('a wrapper that also holds text of its own is not hidden either',async()=>{
    const {tab,context}=await open('/text.html');
    try{
      const [found]=await hideHostOverlays(tab);
      assert.equal(found.wrapped,false);
      assert.equal(await tab.getByText('Text of the page').isVisible(),true);
      assert.equal(await tab.locator('#nl-hud-frame').isVisible(),false);
    }finally{await context.close()}
  });

  test('a real 90% browser zoom lays 375, 390 and 430 CSS px out at 416, 433 and 477, and is named; 100% is not',
    {skip:process.platform==='linux'&&!process.env.DISPLAY?'needs a display: run under xvfb-run':false},async()=>{
    const level=Math.log(0.9)/Math.log(1.2);
    for(const [zoomed,expected] of [[true,[[375,416],[390,433],[430,477]]],[false,[[375,375],[390,390],[430,430]]]]){
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),'g2-zoom-'));
      try{
        fs.mkdirSync(path.join(dir,'Default'));
        // Where Chromium keeps a zoom set with Ctrl and minus: the profile's default zoom level.
        if(zoomed)fs.writeFileSync(path.join(dir,'Default','Preferences'),JSON.stringify({partition:{default_zoom_level:{x:level}}}));
        const context=await playwright.chromium.launchPersistentContext(dir,{headless:false,viewport:{width:1280,height:800},deviceScaleFactor:1});
        try{
          const tab=context.pages()[0]??await context.newPage();
          await tab.goto(`${origin}/plain.html`);
          for(const [width,inner] of expected){
            await tab.setViewportSize({width,height:800});
            const seen=await tab.evaluate(()=>({inner:innerWidth,dpr:devicePixelRatio}));
            assert.equal(seen.inner,inner,`${zoomed?'90%':'100%'} at ${width}`);
            const problem=viewportProblem(seen,width,1);
            if(zoomed)assert.match(problem,new RegExp(`laid out ${inner} CSS px wide for ${width} px asked for \\(the browser window is zoomed to 90%`));
            else assert.equal(problem,null);
          }
        }finally{await context.close()}
      }finally{fs.rmSync(dir,{recursive:true,force:true})}
    }
  });
});
