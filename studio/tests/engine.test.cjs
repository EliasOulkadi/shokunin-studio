const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const engine = require('../src/engine.js');
const first = require('../examples/review.json');
const second = require('../examples/recheck.json');
const sample = () => engine.parse(first,'review.json');
const source = fs.readFileSync(path.resolve(__dirname,'../Shokunin-Studio.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];

test('observation comparison, duplicate consolidation and priority',()=>{
  const batch=sample();
  const result=engine.merge([batch,batch]);
  assert.equal(batch.passed,1);
  assert.equal(result.findings.length,3);
  assert.equal(result.findings[0].level,'Critical');
  assert.equal(result.findings[1].copies,2);
  assert.deepEqual(engine.plan(result.findings).map(t=>t.ids.length),[1,2]);
});
test('a repeated report keeps decisions and absent findings are never certified fixed',()=>{
  const a=engine.merge([sample()]);
  a.findings[1].state='Confirmed';
  a.findings[2].owner='Ops';
  a.findings[2].state='Dismissed';
  const b=engine.merge([engine.parse(second,'recheck.json')],a.findings,a.counter);
  assert.deepEqual(b.missing.map(f=>f.asset),['billing']);
  assert.deepEqual(b.findings.map(f=>f.state),['In review','Dismissed']);
  assert.deepEqual(b.findings.map(f=>f.delta),['Changed','Repeated']);
  assert.equal(b.findings[1].owner,'Ops');
  assert.equal(b.findings[0].id,a.findings[1].id);
  assert.equal(a.findings[1].observed,'30 days');
});
test('SARIF resolves rule metadata, valid zero scores and indexed artifacts',()=>{
  const run={tool:{driver:{name:'Example',rules:[{id:'A',properties:{'security-severity':'9.4'}}]}},
    artifacts:[{location:{uri:'source.ts'}}],
    results:[{ruleId:'A',message:{text:'Observation'},locations:[{physicalLocation:{artifactLocation:{index:0},region:{startLine:42}}}]},
      {ruleIndex:0,message:{text:'Note'},properties:{'security-severity':0}},
      {kind:'pass',message:{text:'Passed'}}]};
  const {rows}=engine.parse({runs:[run]},'example.sarif');
  assert.deepEqual(rows.map(f=>f.level),['Critical','Info']);
  assert.equal(rows[0].asset,'source.ts');
  assert.equal(rows[0].location,'L42');
});
test('Trivy packages and misconfigurations preserve their source',()=>{
  const batch=engine.parse({Results:[{Target:'Example',Vulnerabilities:[
    {VulnerabilityID:'EX-2',PkgName:'widget',Severity:'MEDIUM',InstalledVersion:'1',FixedVersion:'2'}],
    Misconfigurations:[{ID:'EX-3',Title:'Setting',Message:'Changed',Status:'FAIL'}]}]},'example.json');
  assert.equal(batch.rows.length,2);
  assert.equal(batch.rows[0].expected,'2');
  assert.equal(batch.rows[0].level,'Medium');
  assert.equal(batch.rows[1].source,'example.json');
});
test('invalid input fails before a snapshot can be committed',()=>{
  for(const payload of [{},{runs:[{}]},{findings:[{}]},{observations:[{asset:'x'}]},{Results:[{Target:'x',Secrets:[{}]}]}]) {
    assert.throws(()=>engine.parse(payload,'bad'));
  }
});
test('task conversations isolate findings and omit reviewer notes and owner fields',()=>{
  const c=engine.merge([sample()]);
  c.findings[0].note='Private message';
  c.tasks=engine.plan(c.findings).map((t,i)=>({...t,id:'T-'+i}));
  const ctx=engine.context(c,'T-0',c.findings[2].id);
  assert.equal(ctx.total,1);
  assert.equal(ctx.findings[0].asset,'billing');
  assert.doesNotMatch(JSON.stringify(ctx),/Private message|owner":/);
  assert.match(engine.answer(c,'T-0',c.findings[2].id),/No such finding/);
  assert.match(engine.answer(c,'main','¿Qué hay?'),/hallazgos abiertos/);
  assert.match(engine.answer(c,'planner','plan'),/T-1/);
});

// Exercise the actual packaged script against a minimal view sink, without a network or browser.
async function app() {
  const elements=new Map();
  function element(q) {
    if(!elements.has(q)) elements.set(q,{innerHTML:'',value:'',focus(){},showModal(){this.open=true;},close(){this.open=false;},
      querySelector(){return null;},addEventListener(){}});
    return elements.get(q);
  }
  const doc={documentElement:{dataset:{theme:'dark'},hasAttribute:()=>false},body:{},addEventListener(){},
    querySelector:q=>q.includes('canvas')?null:element(q)};
  const env=vm.createContext({document:doc,crypto,structuredClone,location:{protocol:'file:'},window:{scrollTo(){}},
    matchMedia:()=>({addEventListener(){},matches:false}),setTimeout:()=>0,clearTimeout(){},Blob,URL,console});
  const run=code=>vm.runInContext(code,env);
  await run(source);
  return {run,element,env};
}
test('portable artifact renders all sections and three graph modes with real records',async()=>{
  const {run,element}=await app();
  await new Promise(resolve=>setImmediate(resolve));
  const html=()=>element('#main').innerHTML;
  assert.match(html(),/Create your first task/);
  assert.doesNotMatch(html(),/Aster Store staging|SEC-042/);
  assert.doesNotMatch(element('#rail').innerHTML,/Explore Graph/);
  run("action('example')");
  assert.match(html(),/Incomplete evidence/);
  run("action('mode:Terrain')");
  assert.match(html(),/Exposure map/);
  assert.equal((html().match(/class="pin /g)||[]).length,5);
  for(const mode of ['Paths','Bubbles','Terrain']){
    run(`action('mode:${mode}')`);
    assert.ok(!html().includes('undefined'));
    if(mode==='Bubbles') assert.equal((html().match(/class="orb"/g)||[]).length,5);
  }
  for(const name of run("navGroups.flatMap(([,items])=>items.map(a=>a[0])).concat('Settings')")){
    run(`action('page:${name}')`);
    assert.match(html(),/<h1>/,name);
    assert.doesNotMatch(html(),/d="undefined"/);
  }
});
test('new project, import, thread isolation, review history, filters, notes and exports',async()=>{
  const {run,element,env}=await app();
  env.a=first;env.b=second;
  run("action('new'); onSubmit({name:'<svg onload=alert(1)>',goal:'Quality',scope:'Private'})");
  assert.doesNotMatch(element('#head').innerHTML,/<svg onload/);
  await run("importFiles([{name:'1.json',text:async()=>JSON.stringify(a)}],false)");
  assert.equal(run('c.findings.length'),3);
  assert.equal(run('c.tasks.length'),2);
  run("action('page:Overview'); action('chat:planner')");
  await run("ask('planner','plan')");
  assert.match(element('#main').innerHTML,/T-1/);
  await run("telegramCommand('/task T-1 evidence')");
  assert.equal(run("c.chats['T-1'].length"),2);
  assert.equal(run('c.chats.planner.length'),2);
  run("action('filter');onSubmit({query:'',asset:'exports',filter:'High'})");
  assert.equal(run('filtered().length'),1);
  run("action('triage');onSubmit({state:'Confirmed',owner:'Ops',note:'check'})");
  run("action('note');onSubmit({text:'NEVER_EXPORT'})");
  assert.doesNotMatch(run('report()'),/NEVER_EXPORT/);
  await run("importFiles([{name:'2.json',text:async()=>JSON.stringify(b)}],false)");
  assert.equal(run('c.history[0].previous.length'),3);
  assert.equal(run('c.missing.length'),1);
  assert.equal(run('c.findings[0].owner'),'Ops');
  assert.match(run('report()'),/Absent in latest snapshot/);
  await run("importFiles([{name:'bad.json',text:async()=>'???'}],false)");
  assert.equal(run("c.findings.length"),2);
  assert.ok(run("ui.lastError"));
});
test('script renders untrusted evidence as text and paginates large batches',async()=>{
  const {run,element}=await app();
  run("activate(createProject({name:'Local'})); commitReview([engine.parse({findings:Array.from({length:108},(_,i)=>({asset:'asset'+i,name:'<img src=x>',level:'high',impact:'</p><script>abc'}))},'test')],false);render()");
  assert.doesNotMatch(element('#main').innerHTML,/<img src=x>|<script>/);
  run("action('mode:Bubbles');action('bubbleNext');action('bubble:0')");
  assert.match(element('#dialog').innerHTML,/asset5/);
  run("action('page:Findings');action('next');action('next')");
  assert.equal(run('ui.offset'),100);
  assert.equal(run('c.tasks.length'),108);
});
test('changing model does not mix histories or send local notes',async()=>{
  const {run,env}=await app();
  env.body=null;
  run("config={token:'TEST',models:{deepseek:'Test'}};c.models.main='deepseek';api=async(_,obj)=>{globalThis.body=obj;return {answer:'Ready'}}");
  await run("ask('main','What is the status?')");
  assert.equal(env.body.history.length,0);
  assert.equal(run('c.chats.main.at(-1).text'),'Ready');
  await run("ask('main','And now?')");
  assert.equal(env.body.history.length,2);
  run("c.models.main='codex'");
  await run("ask('main','Hello')");
  assert.equal(run('c.chats.main.at(-1).error'),true);
});

test('two agent briefing runs concurrently and tracks both responses',async()=>{
  const {run,env}=await app();
  env.jobs=new Map();
  run("config={token:'TEST',models:{deepseek:'Test',codex:'Test'},channels:[]};c.models.main='codex';c.models.planner='deepseek';api=(_,obj)=>new Promise(resolve=>jobs.set(obj.role,resolve))");
  const pending=run("runBriefing()");
  assert.equal(run("busy.size"),2);
  assert.equal(env.jobs.size,2);
  env.jobs.get('planner')({answer:'Plan'});
  env.jobs.get('main')({answer:'Summary'});
  await pending;
  assert.equal(run('c.chats.main[1].text'),'Summary');
  assert.equal(run('c.chats.planner[1].text'),'Plan');
  assert.equal(run('busy.size'),0);
});
test('a Telegram selection follows the task thread until changed',async()=>{
  const {run}=await app();
  run("action('example');bot={}");
  await run("telegramCommand('/task T-1')");
  await run("telegramCommand('evidence')");
  assert.equal(run("c.chats['T-1'][0].via"),'Telegram');
  await run("telegramCommand('/main')");
  await run("telegramCommand('status')");
  assert.equal(run("c.chats.main.length"),2);
  assert.equal(run("c.chats['T-1'].length"),2);
});
test('a failed source prevents partial commits and cancellation stops all readers',async()=>{
  const {run,env}=await app();
  env.a=first;
  run("activate(createProject({name:'Test'}))");
  await run("importFiles([{name:'1',text:async()=>JSON.stringify(a)},{name:'2',text:async()=>'???'}],false)");
  assert.equal(run('c.history.length'),0);
  const pending=run("importFiles([{name:'1',text:async()=>JSON.stringify(a)}],false)");
  run("action('cancel')");
  await pending;
  assert.equal(run('c.findings.length'),0);
  assert.match(run('ui.lastError'),/cancelled/);
});
test('Web Worker entrypoint reads source bytes and creates the same report as inline parsing',async()=>{
  const {run,env}=await app();
  env.a=first;
  env.URL={createObjectURL:blob=>blob,revokeObjectURL:()=>{}};
  env.Worker=class {
    constructor(blob) { this.blob=blob; }
    async postMessage(data) {
      const ctx=vm.createContext({postMessage:m=>this.onmessage({data:m})});
      vm.runInContext(await this.blob.text(),ctx);
      await ctx.onmessage({data});
    }
    terminate() {}
  };
  run("activate(createProject({name:'Review'}))");
  await run("importFiles([{name:'1',text:async()=>JSON.stringify(a)}],false)");
  assert.equal(run('c.findings.length'),3);
  assert.equal(run('c.history[0].sources[0].matched'),1);
});
test('threshold dispatches one summary and repeated reports do not send twice',async()=>{
  const {run,env}=await app();
  env.a=first;env.calls=[];
  run("activate(createProject({name:'Review'}));config={token:'TEST',channels:['Discord'],models:{}};c.alerts=['Discord'];api=async(_,body)=>calls.push(body)");
  for(let n=0;n<2;n++) await run("importFiles([{name:'1',text:async()=>JSON.stringify(a)}],false)");
  assert.equal(env.calls.length,1);
  assert.deepEqual({...env.calls[0]},{channel:'Discord',kind:'Critical',count:1});
});
test('snapshot comparison displays changed evidence and preserves absence as unverified',async()=>{
  const {run,env,element}=await app();
  env.a=first;env.b=second;
  run("activate(createProject({name:'Review'}));commitReview([engine.parse(a,'a')],false);commitReview([engine.parse(b,'b')],false);action('snapshot:0')");
  assert.match(element('#dialog').innerHTML,/30 days → 14 days/);
  assert.match(element('#dialog').innerHTML,/Invoice access decision/);
  assert.equal(run("c.tasks.find(t=>t.asset==='billing').state"),'Absent');
});
test('terrain produces finite points in both themes and reuses a single mesh',async()=>{
  const {run,env}=await app();
  let points=0;
  const ctx={drawImage(){},stroke(){},beginPath(){},fillRect(){},fill(){},lineTo(){},moveTo(){},
    arc(x,y,r){assert.ok([x,y,r].every(Number.isFinite));points++;}};
  env.canvas={getContext:()=>ctx};
  env.document.createElement=()=>env.canvas;
  run("terrainImage(canvas,0,false)");
  const mesh=run('relief');
  assert.ok(points>1000);
  run("terrainImage(canvas,1,true);terrainImage(canvas,-1,false)");
  assert.equal(run('relief'),mesh);
  assert.equal(run('surfaceCache.size'),3);
});

test('graph exists only in task detail and shows only its evidence',async()=>{
  const {run,element}=await app();
  const view=()=>element('#main').innerHTML;
  run("action('example');action('page:Tasks');action('task:T-2')");
  assert.equal(run("currentTask().id"),'T-2');
  assert.match(view(),/taskDetail/);
  assert.match(view(),/Task chat/);
  assert.match(view(),/Session survives/);
  assert.equal(run("ui.thread"),'T-2');
  run("taskStatus('In progress');action('taskSection:Graph')");
  assert.match(view(),/Task graph/);
  assert.match(view(),/graphRecord:SEC-039/);
  assert.doesNotMatch(view(),/graphRecord:SEC-042/);
  run("action('graphRecord:SEC-039')");
  assert.match(element('#dialog').innerHTML,/Session active/);
  run("action('close');action('taskSection:Activity')");
  assert.match(view(),/Status changed to In progress/);
  run("action('page:Tasks')");
  assert.doesNotMatch(view(),/Explore Graph/);
  assert.equal(run('currentTask()'),null);
});
test('zoom, branch focus, keyboard paging logic and SVG escaping work across 45 records',async()=>{
  const {run}=await app();
  run("activate(createProject({name:'<test>'}));commitReview([engine.parse({findings:Array.from({length:45},(_,i)=>({asset:'a'+(i%2),name:'<script>'+i}))},'team')],false);saveTask({name:'<test>',related:'all'});action('taskSection:Graph');action('zoom:in');action('graphPage:next');action('graphPage:next')");
  assert.equal(run('ui.selected'),'SEC-041');
  assert.equal(run('ui.zoom'),125);
  assert.equal(run("graphData(true).svg.match(/<title>/g).length"),1+2+5*3);
  assert.doesNotMatch(run('graphData(true).svg'),/<script>|data-action|<test>/);
  run("action('branch:one')");
  assert.equal(run('graphData().rows.length'),23);
  run("action('graphStep:next')");
  assert.equal(run('ui.selected'),'SEC-043');
  run("action('branch:all');action('zoom:fit');action('graphPage:next')");
  assert.equal(run('ui.selected'),'SEC-001');
});
test('task chat uses the selected finding and links the answer, even after another decision',async()=>{
  const {run,env,element}=await app();env.a=first;
  run("activate(createProject({name:'demo'}));commitReview([engine.parse(a,'a')],false);openTask('T-2');action('select:SEC-003');action('chat:T-2')");
  await run("ask('T-2','evidencia')");
  assert.match(element('#main').innerHTML,/data-action="ref:SEC-003"/);
  run("action('ref:SEC-003');action('triage');onSubmit({owner:'team',state:'Fixed',note:'verified'})");
  assert.equal(run("currentTask().ids.includes('SEC-003')"),true);
  assert.equal(run('selected().state'),'Fixed');
  assert.equal(run('currentTask().state'),'Open');
});
test('provider answers with missing source IDs are flagged',async()=>{
  const {run,element}=await app();
  run("action('example');config={token:'TEST',models:{deepseek:'Test'}};c.models.main='deepseek';api=async()=>({answer:'SEC-042 and SEC-999'});openChat('main')");
  await run("ask('main','What is the status?')");
  assert.match(element('#main').innerHTML,/Check references/);
  assert.match(element('#main').innerHTML,/data-action="ref:SEC-042"/);
  assert.doesNotMatch(element('#main').innerHTML,/data-action="ref:SEC-999"/);
});
test('snapshot gaps preserve the task, chat, identity, assignment and private memo',async()=>{
  const {run,env}=await app();env.a=first;env.b=second;
  run("activate(createProject({name:'demo'}));commitReview([engine.parse(a,'a')],false);openTask('T-1');action('taskNote');onSubmit({memo:'Q4_INTERNAL_ONLY'});selected().owner='QA'");
  await run("ask('T-1','status')");
  run("commitReview([engine.parse(b,'b')],false);commitReview([engine.parse(a,'a')],false);openTask('T-1')");
  assert.equal(run('selected().delta'),'Reopened');
  assert.equal(run('selected().owner'),'QA');
  assert.equal(run("currentTask().memo"),'Q4_INTERNAL_ONLY');
  assert.equal(run("c.chats['T-1'].length"),2);
  assert.doesNotMatch(run("report()"),/Q4_INTERNAL_ONLY/);
});
test('a project backup preserves history and chats and cannot silently turn on network profiles',async()=>{
  const {run,env}=await app();env.a=first;env.b=second;
  run("activate(createProject({name:'demo'}));commitReview([engine.parse(a,'a')],false);commitReview([engine.parse(b,'b')],false);c.tasks[0].memo='internal';c.alerts=['Slack']");
  await run("ask('main','status')");
  run("c.models.main='codex';globalThis.sourceProject=c;globalThis.archiveText=projectBackup(c)");
  await run("restoreBackup({text:async()=>archiveText})");
  assert.ok(run("sourceProject.key!==c.key"));
  assert.equal(run("c.tasks[0].memo"),'internal');
  assert.equal(run("c.history[0].previous.length"),3);
  assert.equal(run("c.chats.main.length"),2);
  assert.equal(run("c.alerts.length"),0);
  assert.equal(run("providerFor('main')"),'local');
  assert.throws(()=>run("decodeBackup(archiveText.replace('SEC-001','<img>'))"));
  assert.throws(()=>run("decodeBackup(archiveText.replace('assistant','<script>'))"));
});
test('incomplete SARIF and conflicting sources are visible in the packaged app',async()=>{
  const {run,element}=await app();
  run("activate(createProject({name:'demo'}));commitReview(['9','14'].map((observed,i)=>engine.parse({findings:[{name:'ttl',asset:'file',observed}]},'s'+i)),false);navigate('Overview')");
  assert.match(element('#main').innerHTML,/Sources disagree/);
  assert.match(run('report()'),/Sources disagree/);
  await run("importFiles([{name:'bad',text:async()=>JSON.stringify({runs:[]})}],false)");
  assert.equal(run('c.history.length'),1);
  assert.equal(run('selected().variants.length'),2);
});
test('incremental imports keep different sources and replace a corrected one without accumulating copies',async()=>{
  const {run}=await app();
  run("activate(createProject({name:'demo'}));const upload=(source,observed)=>commitReview([engine.parse({findings:[{name:'ttl',asset:'file',observed}]},source)],true);upload('one','9');upload('two','14')");
  assert.equal(run('selected().conflicts'),true);
  run("upload('two','9')");
  assert.equal(run('selected().conflicts'),false);
  assert.equal(run('selected().copies'),2);
  assert.equal(run('selected().delta'),'Changed');
});

test('real first run, freely edited task instructions, isolated chats, graph, reports and backups',async()=>{
  const {run,env,element}=await app();env.a=first;
  const html=()=>element('#main').innerHTML;
  assert.equal(run("c.sample"),false);
  assert.match(html(),/id="firstTask"/);
  assert.match(html(),/name="goal"[^>]*><\/textarea>/);
  assert.match(html(),/name="scope"[^>]*><\/textarea>/);
  run("saveTask({name:'First job',goal:'MYGOAL',scope:'MYSCOPE'});globalThis.t1=currentTask()");
  await run("importFiles([{name:'1.json',text:async()=>JSON.stringify(a)}],false,t1)");
  assert.equal(run("currentTask().id"),'T-1');
  assert.equal(run('c.tasks.length'),1);
  assert.equal(run('taskItems(t1).length'),3);
  run("action('editTask');onSubmit({name:'First job',goal:'MYCHANGE',scope:'NOEXTERNAL'})");
  assert.match(run("engine.answer(c,'T-1','objetivos y limitaciones')"),/MYCHANGE\nNOEXTERNAL/);
  run("saveTask({name:'Second job',goal:'OTHER',scope:'NOTSHARED'});globalThis.t2=currentTask()");
  await run("importFiles([{name:'1.json',text:async()=>JSON.stringify(a)}],false,t2)");
  assert.equal(run('c.findings.length'),6);
  assert.equal(run('c.tasks.length'),2);
  assert.ok(run("t1.ids.every(id=>!t2.ids.includes(id))"));
  run("action('taskSection:Graph')");
  assert.match(html(),/Explore Graph/);
  assert.doesNotMatch(html(),/SEC-001|MYCHANGE/);
  run("action('taskSection:Report')");
  assert.match(html(),/NOTSHARED/);
  assert.doesNotMatch(html(),/SEC-001|MYCHANGE/);
  run("config={token:'TEST',models:{test:'Test'}};c.models.planner='test';api=async(_,obj)=>{globalThis.body=obj;return {answer:'Ready'}}");
  await run("ask('T-1/planner','Plan')");
  assert.equal(env.body.role,'planner');
  assert.equal(env.body.context.goal,'MYCHANGE');
  assert.equal(env.body.context.scope,'NOEXTERNAL');
  assert.equal(env.body.context.total,3);
  assert.doesNotMatch(JSON.stringify(env.body),/NOTSHARED/);
  run("commitReview([engine.parse({findings:[]},'empty')],false,t2);globalThis.restored=decodeBackup(projectBackup(c))");
  assert.equal(run('taskItems(t1).length'),3);
  assert.equal(run('taskItems(t2).length'),0);
  assert.equal(run('restored.tasks.find(t=>t.id===t1.id).scope'),'NOEXTERNAL');
  assert.equal(run("restored.chats['T-1/planner'].length"),2);
});
test('layered graph can handle cycles and disconnected vertices without dropping evidence',async()=>{
  const {run}=await app();
  assert.ok(run("Array.from(computeLayout(['a','b','c'].map(id=>({id})),[{src:'a',dst:'b'},{src:'b',dst:'a'}]).values()).every(p=>Number.isFinite(p.x+p.y))"));
});
test('task brief survives automatic regrouping and cannot inherit project limits',async()=>{
  const {run,env}=await app();env.a=first;
  run("activate(createProject({name:'workspace',goal:'PROJECT',scope:'PROJECT'}));commitReview([engine.parse(a,'file')],false);openTask('T-1')");
  assert.equal(run("engine.context(c,'T-1').goal"),'');
  run("action('editTask');onSubmit({name:'Own task',goal:'free text',scope:'any text'});commitReview([engine.parse(a,'file')],false)");
  assert.equal(run("engine.context(c,'T-1').scope"),'any text');
  assert.equal(run('currentTask().name'),'Own task');
});
test('task bubbles drill down from asset and severity to a matching record',async()=>{
  const {run,env,element}=await app();env.a=first;
  run("saveTask({name:'QA'});commitReview([engine.parse(a,'report')],false,currentTask());openTask('T-1');action('taskSection:Bubbles')");
  assert.match(element('#main').innerHTML,/cluster:1-High/);
  run("action('cluster:1-High')");
  assert.match(element('#dialog').innerHTML,/Archive retention/);
  assert.doesNotMatch(element('#dialog').innerHTML,/Report visibility/);
});

test('six profile choices work without ever backing up the key',async()=>{
  const {run,env,element}=await app();
  run("config.token='session';action('page:Models')");
  assert.equal((element('#main').innerHTML.match(/data-action="connect:/g)||[]).length,6);
  run("api=async(path,payload)=>{globalThis.received=payload;return {models:{codex:'OpenAI · unit'}}}");
  await run("updateProfile({provider:'codex',model:'unit',key:'SECRET_TEST'},true)");
  assert.equal(env.received.key,'SECRET_TEST');
  assert.equal(run("c.models.workers"),'codex');
  assert.doesNotMatch(run('projectBackup(c)+JSON.stringify(config)'),/SECRET_TEST/);
  await run("updateProfile({provider:'codex',remove:true})");
  assert.equal(run("providerFor('T-1')"),'local');
});

test('segment histories stay isolated, matching memory is bounded and owner data stays local',async()=>{
  const {run,env}=await app();
  run(`saveTask({name:'QA',goal:'Archive'});
    config={token:'TEST',models:{codex:'OpenAI · test'}};
    c.models.tasks='codex';
    api=async(_,body)=>{globalThis.last=body;return {answer:'Ready',usage:{input:7,output:2,cached:1}}};
    c.memory=[['T-1','Relevant','archive deadline'],['T-1','Private','private note'],['T-2','Pinned','other task'],['','Pinned','global rule'],['T-1','Pinned','expired']]
      .map(([task,mode,text])=>({task,mode,text,time:now(),source:'Manual',expires:text==='expired'?'2001-01-01':''}));`);
  await run("ask('T-1','Archive?')");
  assert.deepEqual([...env.last.context.memory],['archive deadline']);
  run("action('newSession')");
  await run("ask(ui.thread,'Archive?')");
  assert.equal(env.last.history.length,0);
  assert.equal(run('ui.thread'),'T-1/main-1');
  assert.equal(env.last.role,'T-1');
  assert.doesNotMatch(JSON.stringify(env.last),/private note|other task|global rule|expired/);
  run("c.recall={project:true,prior:true,budget:12}");
  assert.deepEqual([...run("recall(currentTask(),'Archive')")],['global rule']);
  run("c.recall.budget=0");
  assert.equal(run("recall(currentTask(),'Archive').length"),0);
  run("c.memory.splice(2,1);globalThis.copy=decodeBackup(projectBackup(c))");
  assert.equal(run("copy.chats['T-1/main-1'][1].usage.output"),2);
  assert.equal(run("copy.tasks[0].segments"),1);
  assert.equal(run("copy.recall.budget"),0);
  assert.equal(run("copy.memory.length"),4);
});

test('bounded workers, pause, stop, resume, saved runs, inspectable graph and exact cache',async()=>{
  const {run,env,element}=await app();env.a=first;env.pending=[];
  run(`config={token:'TEST',models:{codex:'OpenAI · test'}};
    c.models.workers='codex';
    saveTask({name:'Goals',goal:'SEC-001\\nSEC-002\\nSEC-003',scope:'Keep records local',workers:2,calls:3,records:1,output:512});
    commitReview([engine.parse(a,'file')],false,currentTask());
    api=(_,body)=>new Promise(resolve=>pending.push({resolve,body}));
    globalThis.draft=draftReview(currentTask());`);
  const result=run("executeReview(currentTask(),draft)");
  const tick=()=>new Promise(r=>setImmediate(r));
  await tick();
  assert.equal(env.pending.length,2);
  assert.equal(env.pending[1].body.context.findings[0].id,'SEC-002');
  assert.equal(env.pending[1].body.limit,512);
  run("action('hold:pause')");
  const reply={answer:'Approved evidence',usage:{input:30,output:10,cached:3}};
  env.pending[0].resolve(reply);env.pending[1].resolve(reply);await tick();
  assert.equal(env.pending.length,2);
  run("action('hold:resume')");await tick();
  assert.equal(env.pending.length,3);
  env.pending[2].resolve(reply);await result;
  assert.equal(run('currentTask().runs[0].state'),'Complete');
  assert.equal(run('draftReview(currentTask()).calls'),0);
  assert.equal(run('draftReview(currentTask(),true).calls'),3);
  run("action('taskSection:Graph')");
  assert.match(element('#main').innerHTML,/miniMap/);
  run("action('inspectNode:2')");
  assert.match(element('#dialog').innerHTML,/Open session/);
  run("action('fold')");
  assert.ok(run("journeyData(currentTask()).nodes.some(n=>n.type==='digest')"));
  assert.doesNotMatch(run("journeySVG(journeyData(currentTask()),true).svg"),/data-action/);
  run("action('goal:1');action('pinTask:T-1');globalThis.copy=decodeBackup(projectBackup(c))");
  assert.equal(run("copy.tasks[0].runs[0].jobs[2].usage.input"),30);
  assert.equal(run("acceptedCount(copy.tasks[0])"),1);
  assert.equal(run("copy.tasks[0].limits.output"),512);
  assert.equal(run("draftReview(copy.tasks[0]).calls"),2);
  assert.match(run('report(currentTask())'),/Approved evidence/);
  run("currentTask().limits.workers=1;currentTask().scope='different'");
  const again=run('executeReview(currentTask(),draftReview(currentTask()))');await tick();
  run("controlReview('stop')");env.pending[3].resolve(reply);await again;
  assert.equal(env.pending.length,4);
  assert.equal(run('latestRun(currentTask()).state'),'Stopped');
  assert.equal(run('latestRun(currentTask()).jobs.at(-1).state'),'Skipped');
});

test('no extra calls after a failure, missing IDs or a truncated answer',async()=>{
  const {run,element}=await app();
  run(`config={token:'TEST',models:{codex:'provider'}};c.models.workers='codex';
    saveTask({name:'Gate',goal:'first\\nsecond\\nthird',calls:2});
    prepareReview();`);
  assert.match(element('#dialog').innerHTML,/Call limit exceeded/);
  await assert.rejects(run("executeReview(currentTask(),draftReview(currentTask()))"),/Call limit/);
  run(`currentTask().limits.calls=4;globalThis.sent=0;
    api=async(_,b)=>{sent++;if(b.context.goal==='first')throw Error('offline');return {answer:'SEC-999',truncated:b.context.goal==='third'}};
    globalThis.d=draftReview(currentTask());d.jobs.push({title:'Synthesis',kind:'main',state:'Queued',answer:'',context:{}});`);
  await run('executeReview(currentTask(),d)');
  assert.equal(run('sent'),3);
  assert.equal(run("latestRun(currentTask()).jobs.map(j=>j.state).join('|')"),'Failed|Check IDs|Truncated|Skipped');
  assert.equal(run("draftReview(currentTask()).calls"),3);
});
test('encrypted portable snapshot authenticates the password and ciphertext',async()=>{
  const {run,env}=await app();
  Object.assign(env,{btoa,atob,TextEncoder,TextDecoder});
  run("saveTask({name:'Sensitive work',goal:'A private decision'})");
  env.blob=await run("sealBackup(projectBackup(c),'a test password')");
  assert.doesNotMatch(Buffer.from(env.blob,'base64').toString(),/Sensitive work|private decision/);
  const data=await run("openSealed(blob,'a test password')");
  assert.equal(JSON.parse(data).review.tasks[0].goal,'A private decision');
  await assert.rejects(run("openSealed(blob,'wrong password')"));
  const broken=Buffer.from(env.blob,'base64');broken[40]^=255;env.blob=broken.toString('base64');
  await assert.rejects(run("openSealed(blob,'a test password')"));
});

test('Supabase snapshots send ciphertext only and restore into a separate project',async()=>{
  const {run,env,element}=await app();
  Object.assign(env,{btoa,atob,TextEncoder,TextDecoder});
  run(`config.token='local';
    action('page:Memory');action('cloudSetup');`);
  assert.match(element('#dialog').innerHTML,/enable row level security/);
  run(`action('close');saveTask({name:'Private plan',goal:'No uploads in clear'});
    api=async(endpoint,body)=>{
      if(endpoint!=='cloud')throw Error('wrong endpoint');
      if(body.action==='login')return {ref:'project',session:'sensitive-handle',expires:3600};
      if(body.action==='save'){globalThis.snapshot=body;return {id:'version-id'};}
      if(body.action==='read')return {data:snapshot.data};
      if(body.action==='list')return {versions:[],more:false};
      return {};
    };`);
  await run("cloudConnect({email:'unit@example.invalid',action:'login'})");
  await run("vaultTransfer(null,'separate password',cloud)");
  assert.equal(env.snapshot.session,'sensitive-handle');
  assert.doesNotMatch(JSON.stringify(env.snapshot),/Private plan|No uploads|separate password/);
  assert.doesNotMatch(run('projectBackup(c)'),/sensitive-handle|unit@example.invalid/);
  const old=run('c.key');
  await run("vaultTransfer('version-id','wrong passphrase',cloud)");
  assert.equal(run('c.key'),old);
  await run("vaultTransfer('version-id','separate password',cloud)");
  assert.notEqual(run('c.key'),old);
  assert.equal(run('c.tasks[0].name'),'Private plan');
  assert.equal(run('Object.keys(c.models).length'),0);
  await run("cloudLogout()");
  assert.equal(run('cloud'),null);
});
