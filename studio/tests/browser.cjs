// Optional browser regression suite. Requires a running Studio server and Playwright.
const {chromium} = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');

(async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror', e=>errors.push(e.message));
    page.setDefaultTimeout(6000);
    const click=action=>page.locator(`[data-action="${action}"]`).first().click();
    const submit=()=>page.locator('#editForm [type="submit"]').click();
    const visible=selector=>page.locator(selector).first().waitFor({state:'visible'});
    await page.goto('http://127.0.0.1:8765/');
    await visible('#firstTask');
    await click('example');
    await click('mode:Terrain');
    await visible('.map canvas');
    await page.evaluate(()=>document.fonts.ready);
    for(const [width,height] of [[1440,900],[1024,768],[390,844],[320,720]]) {
      await page.setViewportSize({width,height});
      for(const mode of ['Paths','Bubbles','Terrain']) {
        await click('mode:'+mode);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),mode+' '+width);
      }
    }
    await click('select:SEC-042');
    await visible('.inspector.shown');
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:1366,height:768});
    await click('page:Tasks');await click('task:T-2');await click('taskSection:Graph');
    await visible('.graphScroll');
    await click('graphTasks:SEC-039');
    await visible('.taskDetail');
    await page.selectOption('[name=taskState]','In progress');
    await click('taskSection:Graph');
    await click('graphRecord:SEC-039');
    await visible('#dialog[open]');
    await click('close');
    await click('taskSection:Activity');
    await page.getByText('Status changed to In progress').waitFor();
    await click('new');
    await page.fill('input[name=name]','QA example');
    await page.fill('textarea[name=goal]','Compare snapshots');
    await submit();
    async function upload(file) {
      await click('import');
      await page.setInputFiles('input[type=file]',path.resolve(__dirname,'../examples/',file));
      await page.selectOption('[name=mode]','replace');
      await submit();
      await visible('[data-action=briefing]');
      await page.getByText('records processed',{exact:false}).first().waitFor();
    }
    await upload('review.json');
    await click('page:Overview');
    assert.equal(await page.locator('.fTable tbody tr').count(),3);
    await click('mode:Bubbles');
    assert.equal(await page.locator('.orb').count(),2);
    await click('bubble:0'); await visible('#dialog[open]');
    await click('close');
    await click('page:Agents');
    await click('briefing');await submit();
    await visible('text=Latest briefing');
    await click('page:Tasks');await click('task:T-1');await click('chat:T-1');
    await page.fill('textarea[name=question]','Evidence');
    await page.keyboard.press('Enter');
    await visible('.messages .assistant');
    await upload('recheck.json');
    await click('page:Overview');
    assert.equal(await page.locator('.fTable tbody tr').count(),2);
    await click('page:History');
    await visible('[data-action="snapshot:1"]');
    await page.reload();await visible('.fTable tbody tr');
    assert.equal(await page.locator('.fTable tbody tr').count(),2);
    await click('page:Reports');
    const download=page.waitForEvent('download');
    await click('download:json');
    assert.match((await download).suggestedFilename(),/\.json$/);
    assert.deepEqual(errors,[]);
    console.log('Browser workflow passed.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
