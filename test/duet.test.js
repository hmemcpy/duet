import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';

test('two independent Chrome profiles pair by QR, sync real video and exchange a still',async t=>{
  const video=execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=12','-t','25','-c:v','libvpx','-deadline','realtime','-f','webm','pipe:1'],{maxBuffer:5000000});
  async function viewer(timezoneId){
    const context=await chromium.launchPersistentContext('',{
      executablePath:process.env.CHROME,timezoneId,deviceScaleFactor:2,
      ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging','--load-extension='+resolve('extension')]
    });
    t.after(()=>context.close());context.setDefaultTimeout(12000);
    context.on('weberror',e=>console.error(e.error()));
    const page=context.pages()[0];
    await page.route('https://duet.test/**',route=>route.fulfill({contentType:'text/html',body:`<video muted controls src="data:video/webm;base64,${video.toString('base64')}"></video>`}));
    await page.goto('https://duet.test/');
    await page.waitForFunction(()=>document.querySelector('video').readyState>=2);
    const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
    const id=new URL(worker.url()).host;
    const cdp=await context.browser().newBrowserCDPSession();
    const [{targetId}]=(await cdp.send('Target.getTargets',{filter:[{type:'tab'}]})).targetInfos;
    await cdp.send('Extensions.triggerAction',{id,targetId});
    // Headless Chrome doesn't expose native side panels as Playwright pages.
    const panel=await context.newPage();await panel.setViewportSize({width:370,height:760});
    await panel.goto(`chrome-extension://${id}/panel.html`);await page.bringToFront();
    return {page,panel};
  }
  const [a,b]=await Promise.all([viewer('Asia/Jerusalem'),viewer('Europe/Moscow')]);
  const screenshot=async(p,name)=>{if(process.env.CAPTURES)await p.screenshot({path:resolve(process.env.CAPTURES,name+'.png')})};
  await screenshot(a.panel,'home');
  await a.panel.click('#create');await b.panel.click('#join');
  await a.panel.waitForSelector('#qr');await screenshot(a.panel,'invite');
  await b.panel.fill('#code','invalid');await b.panel.click('#accept');await b.panel.waitForSelector('#notice');
  for(const [from,to] of [[a,b],[b,a]]){
    await from.panel.waitForSelector('#qr');
    const png=await from.panel.getAttribute('#qr','src');
    await to.panel.setInputFiles('#file',{name:'code.png',mimeType:'image/png',buffer:Buffer.from(png.split(',')[1],'base64')});
    await to.panel.waitForFunction(()=>document.querySelector('#code').value.startsWith('duet1:'));
    await to.panel.click('#accept');
  }
  for(const {panel} of [a,b]){
    await panel.waitForSelector('#room');
    await panel.waitForFunction(()=>document.querySelector('#sync').textContent==='Paused');
  }
  await a.panel.check('#history');
  await a.page.evaluate(()=>document.querySelector('video').play());
  await b.page.waitForFunction(()=>document.querySelector('video').currentTime>1.4);
  await b.page.evaluate(()=>{const v=document.querySelector('video');v.volume=.25;v.pause();v.currentTime=12});
  await a.page.waitForFunction(()=>{const v=document.querySelector('video');return v.paused&&Math.abs(v.currentTime-12)<.1});
  assert.equal(await a.page.locator('video').evaluate(v=>v.volume),1);
  await b.panel.fill('#message','Did you see that?');await b.panel.press('#message','Enter');await a.panel.getByText('Did you see that?').waitFor();
  await a.panel.click('#capture');await a.panel.waitForSelector('#scrub');
  await a.panel.locator('#scrub').press('Home');await a.panel.waitForFunction(()=>document.querySelector('#stamp').textContent.startsWith('0:0'));
  const rect=await a.panel.locator('#frame').boundingBox();
  await a.panel.mouse.move(rect.x+10,rect.y+10);await a.panel.mouse.down();await a.panel.mouse.move(rect.x+80,rect.y+50,{steps:12});await a.panel.mouse.up();
  assert.equal(await b.panel.locator('article img').count(),0);
  await a.panel.fill('#message','Right here!');await a.panel.press('#message','Enter');
  await b.panel.waitForFunction(()=>document.querySelector('article img')?.naturalWidth>0);
  await screenshot(b.panel,'chat');
  await b.panel.click('article:not(.mine) button');await a.page.waitForFunction(()=>document.querySelector('video').currentTime<2);
  await b.panel.click('#play');await a.page.waitForFunction(()=>!document.querySelector('video').paused);
  await b.panel.click('#leave');await a.page.waitForFunction(()=>document.querySelector('video').paused);
});
