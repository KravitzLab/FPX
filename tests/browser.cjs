const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const done=async(runs,reused)=>page.waitForFunction(({runs,reused})=>{const e=document.querySelector('#status');return e.textContent.startsWith('Updated')&&+e.dataset.runs===runs&&(reused==null||+e.dataset.reused===reused);},{runs,reused},{timeout:45000});
 await page.goto('http://127.0.0.1:8765');assert.equal(await page.locator('#run').count(),0);assert.equal(await page.locator('#window').inputValue(),'60');assert.equal(await page.locator('[data-move]').count(),0);assert.equal(await page.locator('.step-dff .handle').getAttribute('aria-disabled'),'true');assert(await page.locator('.step-regress [data-remove]').isDisabled());assert.equal(await page.locator('.step-filter .handle').getAttribute('aria-disabled'),'false');assert.equal(await page.locator('.stage-shade').count(),3);assert.equal(await page.locator('.stage-shade').evaluateAll(es=>new Set(es.map(e=>getComputedStyle(e).backgroundColor).filter(c=>c!=='rgba(0, 0, 0, 0)')).size),3);
 await page.click('#synthetic');await page.fill('#syn-count','1');await page.fill('#syn-duration','120');await page.click('#generate');await done(3);
 assert.equal(await page.locator('#detail-table tbody tr').count(),3);assert((await page.locator('#detail-table').innerText()).includes('OK'));
 await page.click('#play');await page.waitForFunction(()=>+document.querySelector('#time-slider').value>1);await page.click('#play');assert.equal(await page.locator('#play').getAttribute('aria-label'),'Play timeline');
 const cutoff=page.locator('[data-param="cutoff"]').first();await cutoff.fill('3');await done(3,2);
 await cutoff.fill('4');await cutoff.fill('5');await done(3,2);await page.locator('.step-bleach .handle').press('ArrowRight');await done(3,2);assert.equal(await page.locator('.step').first().locator('strong').innerText(),'Filter');
 await page.click('#duplicate-workflow');assert.equal(await page.locator('.workflow-chip').count(),5);await page.click('#restore-defaults');await done(3);assert.equal(await page.locator('.workflow-chip').count(),5);assert.equal(await page.locator('[data-param="cutoff"]').first().inputValue(),'2');assert.equal(await page.locator('.recording').count(),1);assert.equal(await page.locator('#time-slider').inputValue(),'0');
 await page.screenshot({path:'/tmp/fpx-desktop.png',fullPage:true});await page.reload();assert.equal(await page.locator('.workflow-chip').count(),5);
 await page.click('#sample');await done(9);assert.equal(await page.locator('.recording').count(),3);await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/fpx-mobile.png',fullPage:true});assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)),'mobile viewport overflows');assert.deepEqual(errors,[]);await browser.close();
 console.log('Browser auto-update, playback, restore defaults, sample and mobile tests passed.');
})().catch(e=>{console.error(e);process.exit(1)});
