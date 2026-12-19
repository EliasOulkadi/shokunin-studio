'use strict';
// Each review job is a bounded, text-only request. No model output is executable.
const bounds={
  workers:['Parallel workers',2,1,6],calls:['Max calls',8,1,50],
  output:['Output tokens / call',2048,128,8192],records:['Records / goal',6,1,24]
};
function readLimits(values={},prior={}) {
  const limits={};
  for(const [key,[label,initial,min,max]] of Object.entries(bounds)){
    const n=Number(values[key]??prior?.[key]??initial);
    if(!Number.isInteger(n)||n<min||n>max)throw Error(label+' must be between '+min+' and '+max+'.');
    limits[key]=n;
  }
  return limits;
}
function reviewFields(task){
  const values=readLimits(task.limits);
  return '<div class="limits">'+Object.entries(bounds).map(([id,[label,,min,max]])=>
    field(id,label,values[id],'type="number" min="'+min+'" max="'+max+'" required')).join('')+'</div>';
}
const goalList=t=>[...new Set((t.goal||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
const acceptedCount=t=>goalList(t).filter(g=>t.accepted?.includes(g)).length;
const latestRun=t=>t.runs?.[ui.runIndex||0];
let activeReview=null;
const runningCount=()=>activeReview?.run.jobs.filter(j=>j.state==='Running').length||0;
function recoverRuns(project){
  for(const task of project.tasks)for(const run of task.runs||[]){
    if(['Running','Paused','Stopping'].includes(run.state)){
      run.state='Interrupted';
      for(const j of run.jobs)if(['Running','Queued'].includes(j.state))j.state='Interrupted';
    }
  }
}
function toggleGoal(i) {
  const t=currentTask(),g=goalList(t)[i];if(!g)return;
  const accepted=new Set(t.accepted);
  if(accepted.has(g))accepted.delete(g);else accepted.add(g);
  t.accepted=[...accepted];log(t.id,'Goal '+(i+1)+(accepted.has(g)?' accepted':' reopened'));
  save();render();
}
function showGoal(i){
  const t=currentTask(),g=goalList(t)[i];
  modal('Goal '+(i+1),'<p class="taskMemo">'+esc(g)+'</p><p>'+esc(t.scope||'No additional constraints')+'</p>'+
    btn('goal:'+i,t.accepted?.includes(g)?'Reopen goal':'Accept goal','secondary'));
}
function goalRows(t){
  return goalList(t).map((g,i)=>btn('goal:'+i,icon(t.accepted?.includes(g)?'verified':'scope',16)+
    '<span>'+esc(g)+'</span>','goalRow',pressed(t.accepted?.includes(g)))).join('')||btn('editTask','Write goals','textLink');
}
function goalContext(t,goal,items,cap){
  const ids=new Set(goal.toUpperCase().match(/\bSEC-\d+\b/g)||[]);
  const words=[...new Set(goal.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu))].slice(0,40);
  const score=f=>{
    const text=[f.name,f.rule,f.asset,f.location].join(' ').toLowerCase();
    return words.reduce((n,w)=>n+Number(text.includes(w)),0);
  };
  const relevant=ids.size?items.filter(f=>ids.has(f.id)):
    items.map(f=>[f,score(f)]).sort((a,b)=>b[1]-a[1]).map(([f])=>f);
  const findings=relevant.slice(0,cap).map(f=>{
    const fields=['id','name','asset','level','state','impact','expected','observed','fix','test','rule','location'];
    const record=Object.fromEntries(fields.filter(k=>f[k]).map(k=>[k,String(f[k]).slice(0,480)]));
    if(record.observed===record.impact)delete record.observed;
    if(f.conflicts)record.conflictingSources=true;
    return record;
  });
  return {task:t.name,goal,scope:t.scope||'',sample:c.sample,findings,omitted:items.length-findings.length,
    missingReferences:[...ids].filter(id=>!findings.some(f=>f.id===id)),memory:recall(t,goal)};
}
const workerQuestion='Review the supplied goal in the language of the goal. Summarize documented evidence with IDs, uncertainty, remediation and acceptance criteria. If records are absent, limit the answer to a defensive review plan.';
const summaryQuestion='Synthesize the supplied reviews in the language of the goals. Prioritize corrective work, flag contradictions and identify missing evidence. Cite only supplied IDs.';
function draftReview(t,fresh=false){
  const limits=readLimits(t.limits),items=taskItems(t);
  const goals=goalList(t).filter(g=>!t.accepted?.includes(g));
  const provider=c.models.workers,profile=config.models[provider];
  if(!goals.length)throw Error(goalList(t).length?'All goals are accepted. Reopen a goal first.':'Write at least one goal in Edit task.');
  if(goals.length>50)throw Error('Use up to 50 pending goals per task. Split this brief into smaller tasks.');
  const jobs=goals.map(goal=>{
    const context=goalContext(t,goal,items,limits.records);
    const previous=!fresh&&t.runs?.filter(r=>!r.restored&&r.profile===profile&&r.provider===provider&&r.limits.output===limits.output)
      .flatMap(r=>r.jobs).find(j=>j.state==='Complete'&&j.kind==='reviewer'&&JSON.stringify(j.context)===JSON.stringify(context));
    return {kind:'reviewer',title:goal,context,state:previous?'Reused':'Queued',answer:previous?.answer||'',sourceTime:previous?.end};
  });
  const calls=jobs.filter(j=>j.state==='Queued').length;
  return {provider,profile,limits,jobs,calls};
}
function prepareReview(fresh=false){
  if(activeReview||ui.run||briefing)return notice('Finish the current run first.');
  if(demoOnly)return notice('Run the local app to start reviews.');
  if(!config.models[c.models.workers])return modal('Choose a worker model',
    '<p>Connect a model and assign it to Review workers before starting this task.</p>'+btn('page:Models','Open models','primary'));
  const task=currentTask();
  let draft;
  try{draft=draftReview(task,fresh);}catch(e){return modal('Review goals','<p>'+esc(e.message)+'</p>'+btn('editTask','Edit task','secondary'));}
  const {jobs,profile,limits,calls}=draft;
  const reused=jobs.length-calls;
  const details=jobs.map(j=>'<details><summary>'+esc(j.state+' · '+clipped(j.title,52))+'</summary><pre class="recordCode">'+esc(JSON.stringify(j.context,null,2))+'</pre></details>').join('');
  const canSummarize=jobs.length>1&&calls>0&&calls<limits.calls;
  const body='<p>'+esc(profile)+' · '+limits.workers+' parallel workers · '+limits.output+' output tokens per call</p>'+
    '<p>'+calls+' new requests · '+reused+' unchanged results · '+limits.calls+' call limit. Published provider rates apply. This limit excludes manual chat.</p>'+
    (reused?btn('fresh','Recompute all goals','textLink'):'')+
    (canSummarize?'<label class="inlineCheck"><input name="summary" type="checkbox" checked> Add one synthesis call using excerpts from the results</label>':'')+
    '<p>Only the fields below and review instructions go to this model. Keep this tab open. Check for sensitive data before sending.</p>'+details;
  if(calls>limits.calls)return modal('Call limit exceeded',body+btn('editTask','Adjust limits','secondary'));
  modal('Review '+task.id,body,values=>{
    if(task!==currentTask()||activeReview||ui.run||config.models[draft.provider]!==profile)throw Error('Task or model changed. Reopen the review.');
    if(canSummarize&&values.summary==='on')jobs.push({title:'Synthesis',kind:'main',state:'Queued',answer:'',context:{}});
    void executeReview(task,draft);
  },calls?'Start review':'Open results');
}
function checkpoint(control,message){
  const {run,id}=control;
  if(message)log(id,message);
  if(run.state==='Running'&&control.paused)run.state='Paused';
  save();render();
}
function controlReview(op){
  const control=activeReview;
  if(!control||control.id!==currentTask()?.id||control.stop)return;
  control.paused=op==='pause';control.stop=op==='stop';
  control.run.state=control.stop?'Stopping':control.paused?'Paused':'Running';
  if(!control.paused)for(const wake of control.waiters.splice(0))wake();
  checkpoint(control,'Queue · '+control.run.state+' · dispatched requests finish normally.');
}
async function executeReview(task,draft){
  if(activeReview)return;
  if(draft.jobs.filter(j=>j.state==='Queued').length>draft.limits.calls)throw Error('Call limit exceeded.');
  const run={...draft,start:now(),state:'Running'};
  (task.runs??=[]).unshift(run);
  const control=activeReview={run,id:task.id,waiters:[],paused:false,stop:false};
  const {jobs,limits,provider,profile}=run;
  task.state='In progress';
  Object.assign(ui,{section:'Sessions',session:'0',runIndex:0,drawer:false,mapMode:'journey'});
  checkpoint(control,'Review started · '+profile);
  let next=0,sent=0;
  const available=async()=>{
    while(control.paused&&!control.stop)await new Promise(resolve=>control.waiters.push(resolve));
    return !control.stop;
  };
  async function send(job,slot){
    if(control.stop||sent>=limits.calls)return;
    sent++;
    Object.assign(job,{start:now(),slot,state:'Running'});
    checkpoint(control,'Worker '+slot+' · '+clipped(job.title,92));
    try{
      const answer=await api('chat',{provider,profile,limit:limits.output,role:job.kind,context:job.context,
        question:job.kind==='main'?summaryQuestion:workerQuestion});
      job.answer=answer.answer;job.usage=answer.usage;
      const allowed=new Set(job.kind==='main'?job.context.references:job.context.findings.map(f=>f.id));
      const unknown=[...new Set(job.answer.toUpperCase().match(/\bSEC-\d+\b/g))].filter(id=>!allowed.has(id));
      job.state=answer.truncated?'Truncated':unknown.length?'Check IDs':'Complete';
      if(unknown.length)job.answer='Unverified IDs · '+unknown.join(', ')+'\n\n'+job.answer;
    } catch(e){job.state='Failed';job.answer=e.message;}
    job.end=now();
    checkpoint(control,'Worker '+slot+' · '+job.state+' · '+usageLabel(job.usage));
  }
  async function worker(n){
    while(next<jobs.length&&await available()){
      const job=jobs[next++];
      if(!job||job.kind==='main')return;
      if(job.state==='Queued')await send(job,n);
    }
  }
  try{
    await Promise.all(Array.from({length:Math.min(limits.workers,jobs.length)},(_,i)=>worker(i+1)));
    const summary=jobs.find(j=>j.kind==='main');
    if(summary&&await available()){
      const ready=jobs.filter(j=>['Complete','Reused'].includes(j.state));
      if(ready.length===jobs.length-1){
        summary.context={scope:task.scope||'',references:[...new Set(ready.flatMap(j=>j.context.findings.map(f=>f.id)))],
          reviews:ready.map(j=>({goal:j.title,result:j.answer.slice(0,1500)}))};
        await send(summary,1);
      }else summary.state='Skipped';
    }
  }finally{
    for(const job of jobs)if(job.state==='Queued')job.state='Skipped';
    run.state=control.stop?'Stopped':jobs.every(j=>['Complete','Reused'].includes(j.state))?'Complete':'Needs review';
    run.end=now();activeReview=null;
    checkpoint(control,'Review · '+run.state+' · '+sent+' calls');
  }
}
function selectSession(id){
  const t=currentTask();if(!t)return;
  Object.assign(ui,{section:'Sessions',session:id,drawer:false,expanded:false,tab:'Chat',thread:id==='planner'?t.id+'/planner':id.startsWith('main-')?t.id+'/'+id:t.id});
  render(true);
}
function reviewControls(t){
  if(activeReview?.id!==t.id)return btn('review',icon('play',15)+'Run agents','primary',activeReview||demoOnly?'disabled':'');
  if(activeReview.stop)return '<code>Stopping…</code>';
  const pause=activeReview.paused;
  return btn('hold:'+(pause?'resume':'pause'),icon(pause?'play':'pause',15)+(pause?'Resume':'Pause'),'subtle')+btn('hold:stop','Stop','subtle');
}
function runDirectory(){
  const tasks=c.tasks.filter(t=>t.runs?.length);
  return tasks.length?'<h2 class="gapHead">Task sessions</h2>'+tasks.map(t=>{
    const r=t.runs[0];
    return row('openRun:'+t.id,'users',t.name,r.profile+' · '+r.jobs.length+' jobs',esc(r.state));
  }).join(''):'';
}
function sessionStats(t) {
  const turns=[...t.runs?.flatMap(r=>r.jobs)||[],...[...mainThreads(t),t.id+'/planner'].flatMap(id=>(c.chats[id]||[]).filter(m=>m.role==='assistant'&&m.provider!=='local'))];
  const calls=turns.filter(j=>j.start||j.role);
  const measured=calls.filter(j=>j.usage);
  const total=key=>measured.reduce((n,j)=>n+j.usage[key],0).toLocaleString('en');
  return '<div class="sessionStats"><span>Task tokens</span><strong>'+total('input')+' <small>in</small> &nbsp; '+total('output')+' <small>out</small></strong><code>'+total('cached')+' cached · '+measured.length+'/'+calls.length+' metered</code></div>';
}
function sessionsView(t,events){
  const run=latestRun(t),id=ui.session||'main',job=run?.jobs[Number(id)];
  const item=(key,symbol,title,sub,status='')=>btn('session:'+key,icon(symbol,16)+'<span>'+esc(clipped(title,46))+'<small>'+esc(sub)+'</small></span>'+
    (status?'<i class="jobDot" data-state="'+esc(status)+'"></i>':''),'sessionItem',pressed(key===id),'');
  const jobs=run?.jobs||[];
  const history=t.runs?.length?select('historyRun','Review history',t.runs.map((r,i)=>[String(i),'Run '+(t.runs.length-i)+' · '+r.state]),String(ui.runIndex||0)):'';
  const selector='<aside class="sessionRail">'+sessionStats(t)+
    line('<span class="workersLabel">Main Agent</span>',btn('newSession',icon('plus',13)+'New','quiet'))+
    mainThreads(t).map((role,i)=>item(i?'main-'+i:'main','ai','Session #'+(i+1),busy.has(role)?'Responding':clipped(c.chats[role]?.at(-1)?.text||'Task chat · '+providerFor(role),32))).join('')+item('planner','list','Planner',providerFor(t.id+'/planner'))+
    item('audit','wave','System events',events.length+' events')+
    '<div class="workersLabel">Workers '+(run?'· '+jobs.filter(j=>!['Running','Queued'].includes(j.state)).length+'/'+jobs.length:'')+'</div>'+history+
    jobs.map((j,i)=>item(String(i),j.kind==='main'?'stack':'person',j.title,(j.slot?'#'+j.slot+' · ':'')+j.state,j.state)).join('')+
    (!run?'<p>'+readLimits(t.limits).workers+' parallel · '+readLimits(t.limits).calls+' calls max</p>':'')+'</aside>';
  let main;
  if(id==='audit')main='<div class="jobBody"><h2>System events</h2>'+activity(events)+'</div>';
  else if(job) {
    const elapsed=job.end&&job.start?((Date.parse(job.end)-Date.parse(job.start))/1000).toFixed(1)+' s':'';
    const refs=job.context.findings?.map(f=>f.id)||job.context.references||[];
    const text=job.answer?chatText({role:'assistant',text:job.answer},t):job.state==='Running'?'Waiting for the provider…':job.state==='Queued'?'Waiting for an available worker.':'No response recorded.';
    main='<div class="jobBody">'+line('<code>'+esc(run.profile)+'</code>',stamp(job.start||job.sourceTime||run.start))+
      '<h2>'+esc(job.title)+'</h2><p>'+esc([job.state,elapsed,job.state==='Reused'?'No new call':usageLabel(job.usage)].filter(Boolean).join(' · '))+'</p>'+
      '<div class="refChips">'+refs.map(r=>btn('ref:'+r,esc(r),'subtle')).join('')+'</div>'+
      '<p class="answerBody">'+text+'</p>'+(job.answer?btn('rememberJob','Save to memory','subtle'):'')+'<details><summary>Input snapshot</summary><pre class="recordCode">'+esc(JSON.stringify(job.context,null,2))+'</pre></details></div>';
  } else {
    main=line('<h2>'+ (id==='planner'?'Planner':'Main Agent · Session #'+(mainThreads(t).indexOf(ui.thread)+1))+'</h2>',btn('taskSection:Overview',acceptedCount(t)+' / '+goalList(t).length+' goals','subtle'))+
      (!c.chats[ui.thread]?.length?'<div class="sessionBrief">'+goalRows(t)+'<p>'+esc(t.scope||'')+'</p></div>':'')+chatView();
  }
  return '<div class="sessions">'+selector+'<section class="sessionMain">'+main+'</section></div>';
}

// ARTEX sessions-tab.tsx uses main:<segment> for independent main histories.
// The first segment keeps the original task ID for existing Studio projects.
function mainThreads(t){
  return Array.from({length:1+(t.segments||0)},(_,i)=>i?t.id+'/main-'+i:t.id);
}
function newSession(){
  const t=currentTask();
  if(!t||t.segments>=199)return notice('Session limit reached.');
  t.segments=(t.segments||0)+1;
  log(t.id,'Started Main Agent session #'+(t.segments+1));
  save();selectSession('main-'+t.segments);
}
