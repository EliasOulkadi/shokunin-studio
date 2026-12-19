// Run with the local app open on port 8765 and Playwright installed.
// Use a dedicated test service without existing keys. The provider route is mocked.
const { chromium }=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(7500);
    const click=key=>page.locator('[data-action="'+key+'"]').first().click();
    const submit=()=>page.locator('#editForm [type=submit]').click();
    await page.route('**/api/v1/chat',route=>route.fulfill({json:{answer:'Review completed',model:'test',usage:{input:80,output:12,cached:0}}}));
    await page.route('**/api/v1/profile',route=>route.fulfill({json:{models:{codex:'OpenAI · test'},channels:[]}}));
    await page.goto('http://127.0.0.1:8765/');
    await click('page:Models');await click('connect:codex');
    await page.fill('input[name=model]','test');await page.fill('input[name=key]','synthetic-key');
    await page.locator('input[name=assign]').check();await submit();
    await page.locator('[data-action="probe:codex"]').waitFor();await click('page:Tasks');
    await page.fill('#firstTask input[name=name]','Release check');
    await page.fill('#firstTask textarea[name=goal]','Review SEC-001\nReview SEC-002');
    await page.setInputFiles('#firstTask input[type=file]',path.join(__dirname,'../examples/review.json'));
    await page.locator('#firstTask [type=submit]').click();
    await click('review');await submit();
    await page.locator('[name=historyRun] option').filter({hasText:'Complete'}).waitFor({state:'attached'});
    await click('session:0');await click('rememberJob');await submit();
    await click('newSession');await page.getByText('Main Agent · Session #2',{exact:true}).waitFor();
    await click('taskSection:Graph');
    await click('mapZoom:in');await click('mapZoom:fit');
    await click('inspectNode:2');await click('jobNode:0');
    await page.locator('.answerBody').waitFor();
    for(const width of [1440,1024,390]){
      await page.setViewportSize({width,height:820});
      for(const section of ['Sessions','Graph','Memory','Report']){
        await click('taskSection:'+section);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),section+' '+width);
      }
    }
    await page.reload();await click('task:T-1');await click('session:0');
    await page.locator('.answerBody').waitFor();
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
