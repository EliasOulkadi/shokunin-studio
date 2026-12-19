'use strict';
const engine = reviewEngine();
const $ = q => document.querySelector(q);
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const demoOnly = document.documentElement.hasAttribute('data-preview');
const connectedHost = !demoOnly && location.hostname === '127.0.0.1' && location.protocol === 'http:';
const ui = {page:'Overview',mode:'Terrain',selected:null,tab:'Evidence',thread:'main',filter:'All',asset:'',
  drawer:false,expanded:false,menu:false,slim:false,query:'',offset:0,bubbleOffset:0,run:null,lastError:'',drafts:{}};
let c, database, projects=[], storageIssue = '', config = {models:{},channels:[]};
let noticeTimer;
function notice(message) {
  $('#notice').textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(()=>$('#notice').textContent='',4600);
}
function log(agent, message) {
  c.events.unshift({time:now(),agent,message});
}
function syncTasks(project,importing=false) {
  const changedAssets = new Set(project.findings.filter(f=>importing && ['Changed','Reopened'].includes(f.delta)).map(f=>f.asset));
  const prior = new Map(project.tasks.filter(t=>!t.manual).map(t=>[t.asset,t]));
  const tasks = engine.plan(project.findings.filter(f=>!f.taskKey)).map(t=>{
    const old = prior.get(t.asset);
    const oldIds=new Set(old?.ids);
    const changed = old && (t.ids.some(id=>!oldIds.has(id)) || changedAssets.has(t.asset));
    const ids=old?[...new Set([...t.ids,...old.ids])]:t.ids;
    return {...old,...t,ids,goal:old?.goal,scope:old?.scope,name:old?.name||t.name,memo:old?.memo,id:old?.id || 'T-'+ ++project.taskNo,state:old && !changed && old.state!=='Absent' ? old.state : 'Open'};
  });
  const activeIds=new Set(tasks.map(t=>t.id));
  const present=new Set(project.findings.map(f=>f.id));
  const retained = project.tasks.filter(t=>t.manual || !activeIds.has(t.id))
    .map(t=>t.manual ? t : {...t,state:t.ids.every(id=>present.has(id))?'Done':'Absent',gaps:0});
  project.tasks = [...tasks,...retained];
}
function createProject({name,goal='',scope=''}, sample=false) {
  const project = {key:uid(),version:0,name,scope,goal,sample,findings:[],counter:0,tasks:[],taskNo:0,
    history:[],missing:[],chats:{},notes:[],events:[],models:{},alerts:[],threshold:'Critical',errors:true};
  if (sample) {
    project.findings = sampleFindings.map(f=>({...f,identity:f.id,source:'Aster Store',format:'Example',
      location:'Staging',rule:f.guard,delta:'Example',sources:['Aster Store'],copies:1}));
    project.counter = 42;
    syncTasks(project);
  }
  project.events.push({time:now(),agent:'Studio',message:sample?'Example project loaded. All records are synthetic.':'Review created.'});
  return project;
}
function selected() {
  return c.findings.find(f=>f.id===ui.selected);
}
function openDB() {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('shokunin-studio-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('projects',{keyPath:'key'});
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  });
}
function request(req) {
  return new Promise((resolve,reject)=>{
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
function save() {
  if (!database || storageIssue) return;
  const version = c.version++;
  const snapshot = structuredClone(c);
  const tx = database.transaction('projects','readwrite');
  const store = tx.objectStore('projects');
  const check = store.get(c.key);
  let conflict=false;
  check.onsuccess=()=>{
    if ((check.result?.version || 0) !== version) {
      conflict=true;
      tx.abort();
    } else store.put(snapshot);
  };
  tx.onabort=()=>{
    storageIssue=conflict?'Changed in another tab. Export your work and reload.':'Storage full or unavailable. Export before closing.';
    render(); notice(storageIssue);
  };
}
function activate(project) {
  c=project;ui.firstForm=null;ui.returnTask=null;
  if (!projects.includes(c)) projects.push(c);
  Object.assign(ui,{page:project.sample?'Overview':'Tasks',mode:'Summary',listMode:'Current',taskOffset:0,taskId:null,taskQuery:'',taskFilter:'All',zoom:0,branch:false,selected:c.findings[0]?.id,thread:'main',tab:'Evidence',drawer:false,
    query:'',filter:'All',asset:'',offset:0,bubbleOffset:0,expanded:false,menu:false,drafts:{},lastError:''});
  try { if (!demoOnly) localStorage.setItem('studio.active',c.key); } catch {}
  render();
}
async function boot() {
  let active;
  if (!demoOnly) {
    try {
      database=await openDB();
      projects=await request(database.transaction('projects').objectStore('projects').getAll());
      active=localStorage.getItem('studio.active');
      if(localStorage.getItem('studio.light')==='yes') document.documentElement.dataset.theme='light';
    } catch { storageIssue='Session only. Export before closing.'; }
  }
  if(!projects.some(p=>p.sample)) projects.push(createProject({name:'Aster Store',goal:'Prioritize the staging review and assign follow-up work.',scope:'Staging'},true));
  if(!demoOnly&&!projects.some(p=>!p.sample)) projects.unshift(createProject({name:'My workspace'}));
  for(const p of projects)recoverRuns(p);
  const project=projects.find(p=>p.key===active&&!p.sample)||projects.find(p=>!p.sample)||projects[0];
  activate(project);
  if (!project.version) save();
  if (connectedHost) {
    try {
      const res = await fetch('/api/v1/config',{headers:{'X-Studio':'local'}});
      if(!res.ok) throw Error();
      const settings = await res.json();
      if (!settings.token) throw Error();
      config=settings; render();
    } catch { notice('Local service unavailable. Offline review is still active.'); }
  }
}
async function api(endpoint,body) {
  if(!config.token) throw Error('Start studio/serve.py to connect integrations.');
  const result = await fetch('/api/v1/'+endpoint,{method:'POST',
    headers:{'Content-Type':'application/json','X-Studio':config.token},
    body:JSON.stringify(body),signal:AbortSignal.timeout(75000)});
  const payload=await result.json();
  if(!result.ok) throw Error(payload.error || 'Service unavailable.');
  return payload;
}
async function alertChannels(kind,count) {
  if (c.sample || !config.token || !c.alerts.length) return;
  const project = c;
  const targets=[...project.alerts];
  const results=await Promise.allSettled(targets.map(channel=>api('alerts',{channel,kind,count})));
  results.forEach((result,i)=>{
    const status=result.status==='fulfilled'?'sent':'failed';
    project.events.unshift({agent:targets[i],message:`${kind} alert ${status}.`,time:now()});
  });
  if(c===project) { save(); render(); }
}
function commitReview(batches,append,task=null) {
  // A task snapshot only replaces records previously imported into this task.
  if(task) batches=batches.map(batch=>({...batch,rows:batch.rows.map(r=>({...r,
    identity:JSON.stringify([task.id,r.identity]),taskKey:task.id}))}));
  const old=c.findings;
  const local=old.filter(f=>task?f.taskKey===task.id:!f.taskKey);
  const update=engine.merge(batches,local,c.counter,c.history,append);
  if(append) {
    const ids=new Set(update.missing.map(f=>f.id));
    update.findings.push(...old.filter(f=>ids.has(f.id)).map(f=>({...f,delta:'Retained'})));
    update.findings.sort(engine.order);
    update.missing=[];
  }
  const incoming=update.findings.filter(f=>f.delta!=='Retained');
  const unrelated=old.filter(f=>task?f.taskKey!==task.id:!!f.taskKey);
  update.findings=update.findings.concat(unrelated.map(f=>({...f,delta:'Retained'}))).sort(engine.order);
  if(task) {
    task.ids=[...new Set([...incoming.map(f=>f.id),...task.ids])];
    if(incoming.some(f=>['New','Reopened','Changed'].includes(f.delta))) task.state='In progress';
    log(task.id, incoming.length+' findings from '+batches.map(b=>b.source).join(', '));
  }
  const sources=batches.map(b=>({file:b.source,format:b.format,total:b.rows.length,matched:b.passed}));
  c.history.unshift({time:now(),taskId:task?.id,sources,previous:old,append,missing:update.missing});
  Object.assign(c,update);
  syncTasks(c,true);
  const count = batches.reduce((n,b)=>n+b.rows.length,0);
  const duplicates=count-c.findings.filter(f=>f.delta!=='Retained').length;
  log('Planner',`${c.tasks.filter(t=>t.state!=='Done').length} open tasks grouped by asset.`);
  log('Main Agent',`${count} records processed · ${duplicates} duplicates merged · ${c.missing.length} absent.`);
  Object.assign(ui,{filter:'All',asset:'',query:'',offset:0,bubbleOffset:0,selected:c.findings[0]?.id,tab:'Evidence'});
  const notify=c.findings.filter(f=>['New','Changed','Reopened'].includes(f.delta) &&
    engine.levels.indexOf(f.level)<=engine.levels.indexOf(c.threshold));
  save();
  if(notify.length) void alertChannels(notify[0].level,notify.length);
}
// Only trusted parser code runs in the worker. Report bytes arrive through postMessage.
function readFile(file,run) {
  const workerCode = `const parser = (${reviewEngine.toString()})();
    onmessage = async ({data})=>{
      try {
        const result = parser.parse(JSON.parse(await data.text()),data.name);
        postMessage({result});
      } catch(e) { postMessage({error:e instanceof SyntaxError ? 'Invalid JSON.' : e.message}); }
    };`;
  if(typeof Worker==='undefined') return file.text().then(text=>engine.parse(JSON.parse(text),file.name));
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(new Blob([workerCode],{type:'text/javascript'}));
    let worker;
    try { worker=new Worker(url); } finally { URL.revokeObjectURL(url); }
    const finish=(error,result)=>{
      worker.terminate(); run.workers.delete(worker);
      if(error) reject(Error(file.name+' · '+error));
      else resolve(result);
    };
    run.workers.set(worker,()=>finish('Cancelled'));
    worker.onmessage=({data})=>finish(data.error,data.result);
    worker.onerror=()=>finish('Unable to parse this report.');
    worker.postMessage(file);
  });
}
async function importFiles(files,append,task=null) {
  if(!files.length || ui.run || c.sample) return;
  const run = {workers:new Map(),cancelled:false,done:0,total:files.length,busy:new Map()};
  ui.run=run; ui.lastError=''; ui.page='Agents'; ui.drawer=false; ui.taskId=null; ui.expanded=false;
  log('Planner',`Queued ${files.length} source files.`);
  const results = [];
  let next=0;
  async function reader(n) {
    const agent='Reader '+(n+1);
    while(next<files.length && !run.cancelled) {
      const i=next++;
      run.busy.set(agent,files[i].name);
      log(agent,'Reading '+files[i].name); render();
      const batch = await readFile(files[i],run);
      if(run.cancelled) return;
      results[i]=batch;
      run.done++; run.busy.delete(agent);
      log(agent,`${batch.source} · ${batch.rows.length} records · ${batch.passed} matched expectations.`);
      render();
    }
  }
  try {
    await Promise.all(Array.from({length:Math.min(files.length,4)},(_,n)=>reader(n)));
    if(run.cancelled) throw Error('Cancelled');
    commitReview(results,append,task);
    if(task) openTask(task.id);
    notice('Review complete.');
  } catch(e) {
    ui.lastError=run.cancelled?'Import cancelled. Existing findings kept.':e.message;
    log('Studio',ui.lastError);
    if(!run.cancelled && c.errors) void alertChannels('error',0);
  } finally {
    run.cancelled=true;
    for(const cancel of run.workers.values()) cancel();
    ui.run=null; save(); render();
  }
}
function report(task=null) {
  const review=task?{name:task.name,goal:task.goal,scope:task.scope,sample:c.sample,
    findings:taskItems(task),tasks:[task],missing:c.missing.filter(f=>task.ids.includes(f.id))}:c;
  // Escape active Markdown and HTML constructs in imported fields.
  const md = s=>String(s??'').replace(/\s+/g,' ').replace(/([\\`*_{}\[\]()<>#+!|~&])/g,'\\$1');
  return ['# '+md(review.name),review.sample?'Synthetic example.':'Local evidence review.',
    '## Goal',md(review.goal)||'Unspecified','## Scope',md(review.scope)||'Unspecified',
    `## Findings (${review.findings.length})`,
    ...review.findings.map(f=>[`### ${f.id} · ${md(f.name)}`,`${f.level} · ${f.state} · ${md(f.asset)} ${md(f.location)}`,
      ...(f.conflicts?['**Sources disagree. Review each record.**',...f.variants.map(v=>
        '- '+[v.source,v.level,v.impact,v.observed,v.expected,v.fix,v.test].filter(Boolean).map(md).join(' · '))]:[]),
      ...[['Source',f.sources.join(', ')],['Rule',f.rule],['Evidence',f.impact],['Expected',f.expected],
        ['Observed',f.observed],['Fix',f.fix],['Verification',f.test],['Owner',f.owner],['Review note',f.note]]
        .filter(([,v])=>v).map(([label,v])=>'**'+label+'**  '+md(v))].join('\n\n')),
    ...(task?['## Goal decisions',...goalList(task).map(g=>'- '+(task.accepted?.includes(g)?'Accepted':'Open')+' · '+md(g))]:[]),
    ...(task?.runs?.length?['## Model review · unverified',...task.runs.slice(0,1).flatMap(r=>[
      md(r.start+' · '+r.profile+' · '+r.state),
      ...r.jobs.map(j=>'### '+md(j.title)+' · '+md(j.state)+'\n\n'+md(j.answer)+'\n\n'+md(usageLabel(j.usage)))])]:[]),
    '## Tasks',...review.tasks.map(t=>`- ${t.id} · ${t.state} · ${md(t.name)} · ${t.ids.join(', ')}${!task&&t.goal?' · Goals — '+md(t.goal):''}${!task&&t.scope?' · Limits — '+md(t.scope):''}`),
    '## Absent in latest snapshot',...review.missing.map(f=>`- ${f.id} · ${md(f.name)} (unverified)`)
  ].join('\n\n');
}
