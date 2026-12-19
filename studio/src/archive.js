'use strict';
// A backup is distinct from an evidence import. Never restore an active integration or overwrite a review.
function projectBackup(project) {
  const {name,goal,scope,sample,findings,tasks,history,missing,notes,events,chats,counter,taskNo,memory,recall}=project;
  return JSON.stringify({schema:'studio-project-1',review:{name,goal,scope,sample,findings,tasks,history,missing,notes,events,chats,counter,taskNo,memory,recall}});
}
function decodeBackup(text) {
  const check=ok=>{if(!ok) throw Error('Invalid Studio backup. The current review was kept.');};
  const data=JSON.parse(text);
  check(data?.schema==='studio-project-1'&&data.review);
  const x=data.review;
  const str=v=>{check(typeof v==='string');return v;};
  const num=v=>{check(Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER);return v;};
  const arr=v=>{check(Array.isArray(v));return v;};
  const subset=(o,keys)=>Object.fromEntries(keys.split(' ').filter(k=>o[k]!=null).map(k=>[k,str(o[k])]));
  const sec=v=>{check(/^SEC-\d+$/.test(str(v))&&Number(v.slice(4))<=num(x.counter));return v;};
  const time=t=>{check(Number.isFinite(Date.parse(str(t))));return t;};
  const unique=(list,k)=>{check(new Set(list.map(item=>item[k])).size===list.length);return list;};
  function evidence(list) {
    return unique(unique(arr(list).map(f=>{
      check(str(f.name)&&str(f.asset)&&str(f.identity)&&engine.levels.includes(f.level)&&engine.states.includes(f.state));
      const item={...subset(f,'name taskKey asset identity level state impact observed expected test owner note rule fix fingerprint format source location delta ref guard'),
        id:sec(f.id),sources:arr(f.sources).map(str),copies:num(f.copies)};
      check(item.sources.length&&item.copies);
      if(f.variants) {
        item.variants=arr(f.variants).map(v=>subset(v,'name source level location expected observed impact fix test'));
        item.conflicts=f.conflicts===true;
      }
      if(f.trail&&f.context) {
        item.trail=arr(f.trail).map(str);item.context=arr(f.context).map(str);
        check(item.trail.length===3&&item.context.length===3);
      }
      return item;
    }),'id'),'identity');
  }
  const missing=list=>arr(list).map(f=>({id:sec(f.id),name:str(f.name),asset:str(f.asset)}));
  const project=createProject({name:str(x.name)+' · Restored',goal:str(x.goal),scope:str(x.scope)});
  project.counter=num(x.counter);project.taskNo=num(x.taskNo);
  project.findings=evidence(x.findings);
  project.missing=missing(x.missing);
  project.history=arr(x.history).map(r=>({...subset(r,'taskId'),time:time(r.time),previous:evidence(r.previous),append:r.append===true,
    missing:missing(r.missing),sources:arr(r.sources).map(s=>({file:str(s.file),format:str(s.format),total:num(s.total),matched:num(s.matched)}))}));
  function usage(u){
    return u?{input:num(u.input),output:num(u.output),cached:num(u.cached??0)}:undefined;
  }
  function restoreRun(r){
    const jobs=arr(r.jobs).map(j=>{
      check(['main','reviewer'].includes(j.kind));
      const ctx=j.context;
      let context;
      if(j.kind==='reviewer'){
        const findings=arr(ctx.findings).map(f=>({
          id:sec(f.id),name:str(f.name),asset:str(f.asset),level:str(f.level),state:str(f.state),
          ...subset(f,'impact expected observed fix test rule location'),...(f.conflictingSources?{conflictingSources:true}:{})
        }));
        context={task:str(ctx.task),goal:str(ctx.goal),scope:str(ctx.scope),sample:!!ctx.sample,findings,
          omitted:num(ctx.omitted),missingReferences:arr(ctx.missingReferences).map(str),memory:arr(ctx.memory||[]).map(str)};
      }else context=ctx.reviews?{scope:str(ctx.scope),references:arr(ctx.references).map(sec),
        reviews:arr(ctx.reviews).map(q=>({goal:str(q.goal),result:str(q.result)}))}:{};
      return {title:str(j.title),kind:j.kind,state:str(j.state),answer:str(j.answer),context,
        slot:num(j.slot||0),usage:usage(j.usage),start:j.start&&time(j.start),end:j.end&&time(j.end),sourceTime:j.sourceTime&&time(j.sourceTime)};
    });
    check(jobs.length>0&&jobs.length<=51);
    return {start:time(r.start),end:r.end&&time(r.end),profile:str(r.profile),provider:str(r.provider),
      state:str(r.state),limits:readLimits(r.limits),jobs,restored:true};
  }
  project.tasks=unique(arr(x.tasks).map(t=>{
    check(/^T-\d+$/.test(str(t.id))&&Number(t.id.slice(2))<=project.taskNo);
    check(['Open','In progress','Done','Absent'].includes(t.state));
    check(num(t.segments||0)<200);
    return {id:t.id,segments:t.segments||0,name:str(t.name),state:t.state,ids:arr(t.ids).map(sec),manual:t.manual===true,
      ...subset(t,'memo asset goal scope pinned_at'),limits:readLimits(t.limits),accepted:arr(t.accepted||[]).map(str),
      runs:arr(t.runs||[]).map(restoreRun),gaps:num(t.gaps??0)};
  }),'id');
  recoverRuns(project);
  project.memory=arr(x.memory||[]).map(m=>{
    check(!m.task||project.tasks.some(t=>t.id===m.task));
    check(['Private','Relevant','Pinned'].includes(m.mode));
    return {task:str(m.task),text:str(m.text),mode:m.mode,source:str(m.source),time:time(m.time),expires:m.expires?time(m.expires):''};
  });
  project.recall=recallSettings(x.recall);
  const threads=new Set(['planner','main',...project.tasks.flatMap(t=>[...mainThreads(t),t.id+'/planner'])]);
  for(const [role,messages] of Object.entries(x.chats)) {
    check(threads.has(role));
    project.chats[role]=arr(messages).map(t=>{
      check(['assistant','user'].includes(t.role));
      return {time:time(t.time),role:t.role,text:str(t.text),error:t.error===true,usage:usage(t.usage),...subset(t,'via provider finding model profile')};
    });
  }
  project.notes=arr(x.notes).map(n=>({time:time(n.time),text:str(n.text)}));
  project.events=arr(x.events).map(e=>({time:time(e.time),agent:str(e.agent),message:str(e.message)}));
  project.sample=x.sample===true;
  return project;
}
async function restoreBackup(file) {
  try {
    const copy=decodeBackup(await file.text());
    if(locked()||demoOnly) return notice('Finish current work and disconnect Telegram before restoring.');
    activate(copy);log('Studio','Restored as a separate review. Integrations off.');save();render();
    notice('Restored as a separate review.');
  } catch {notice('Invalid Studio backup. The current review was kept.');}
}
