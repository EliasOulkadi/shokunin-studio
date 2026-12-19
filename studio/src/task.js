'use strict';
function currentTask() {
  return ui.page==='Tasks' && ui.taskId?c.tasks.find(t=>t.id===ui.taskId):null;
}
function taskItems(task) {
  const ids=new Set(task.ids);
  return c.findings.filter(f=>ids.has(f.id));
}
function workingRows() {
  const task=currentTask();
  return task?taskItems(task):filtered();
}
function openTask(id) {
  const task=c.tasks.find(t=>t.id===id);
  if(!task) return;
  const items=taskItems(task);
  Object.assign(ui,{page:'Tasks',taskId:id,section:task.manual||task.runs?.length?'Sessions':'Overview',session:'main',graphWide:false,runIndex:0,mapMode:task.manual||task.runs?.length?'journey':'evidence',camera:null,fold:items.length>14,thread:id,tab:'Chat',drawer:false,menu:false,
    selected:items.find(f=>f.id===ui.selected)?.id||items[0]?.id,offset:0,expanded:false,branch:false,zoom:0});
  render(true);
  if($('.page')) $('.page').scrollTop=0;
  $('#main').focus({preventScroll:true});
  window.scrollTo(0,0);
}
function taskStatus(value) {
  const task=currentTask();
  if(!task||!['Open','In progress','Done'].includes(value)||task.state===value) return;
  task.state=value;
  log(task.id,'Status changed to '+value); save();render();notice('Task updated.');
}
function taskDetails(task) {
  const items=taskItems(task);
  const open=items.filter(engine.active);
  const ids=new Set(items.map(f=>f.id));
  const absent=task.ids.filter(id=>!ids.has(id));
  const related=new Set(task.ids);
  const events=c.events.filter(e=>e.agent===task.id||e.agent===task.id+' · Planner'||e.agent==='Reviewer'&&related.has(e.message.split(' ')[0]));
  const owners=[...new Set(items.map(f=>f.owner).filter(Boolean))].join(', ');
  const status=select('taskState','Task status',task.state==='Absent'?['Absent','Open','In progress','Done']:['Open','In progress','Done'],task.state);
  const trail=btn('page:Tasks',icon('back',15)+'Tasks','quiet')+icon('right',13)+'<code>'+task.id+'</code>';
  const links=btn('editTask',icon('edit')+'Edit task','secondary',activeReview?.id===task.id?'disabled':'')+btn('chat:'+task.id,icon('chat')+'Task chat','subtle')+reviewControls(task);
  const sections=[['Sessions','Sessions'],['Overview','Overview'],['Graph','Explore Graph'],['Bubbles','Bubbles'],['Findings','Findings ('+items.length+')'],['Memory','Memory'],['Activity','Activity'],['Notes','Notes'],['Report','Report']];
  const stat=(label,value)=>`<div><span>${label}</span><strong>${value}</strong></div>`;
  const summary=`<div class="taskSummary">${stat('Open',open.length+' / '+items.length)}${stat('Priority',open.length?sev(open[0]):'—')}
    ${stat('Owner',esc(owners||'Unassigned'))}${stat('Evidence gaps',items.filter(engine.actionable).length)}</div>`;
  let content;
  switch(ui.section) {
    case 'Memory':content=memoryView(task);break;
    case 'Sessions':content=sessionsView(task,events);break;
    case 'Overview':{
      const brief=(label,value)=>'<div class="briefItem"><h3>'+label+'</h3><p class="taskMemo">'+(value?esc(value):btn('editTask','Add '+label.toLowerCase(),'textLink'))+'</p></div>';
      content='<div class="briefGrid">'+'<div><h3>Goals · '+acceptedCount(task)+' / '+goalList(task).length+'</h3>'+goalRows(task)+'</div>'+brief('Scope and limitations',task.scope)+'</div>'+
        line('<h2>Evidence</h2>',c.sample?'':'<div class="row">'+btn('add',icon('plus')+'Add finding','subtle')+loadButton()+'</div>')+
        (items.length?items.slice(0,4).map(f=>row('select:'+f.id,'finding',f.name,f.id+' · '+f.asset+' · '+f.state,sev(f))).join('')+
          (items.length>4?btn('taskSection:Findings','All '+items.length+' findings','textLink'):''):
          '<p>Attach a report or record an observation to populate the graph.</p>')+
        '<h2 class="gapHead">Sessions</h2>'+
        [[task.id,'Main Agent'],[task.id+'/planner','Planner']].map(([key,title])=>row('chat:'+key,key===task.id?'ai':'list',title,
          clipped(c.chats[key]?.at(-1)?.text|| (key===task.id?'Discuss this task and its evidence':'Review priorities and proposed fixes'),120),
          '<code>'+(busy.has(key)?'Working':providerFor(key))+'</code>')).join('')+
        (events.length?'<h2 class="gapHead">Recent activity</h2>'+activity(events.slice(0,3)):'');
      break;
    }
    case 'Bubbles':content=taskBubbles(items);break;
    case 'Report':
      content=btn('download:md',icon('export')+'Download task report','primary')+'<pre class="recordCode">'+esc(report(task))+'</pre>';break;
    case 'Graph':content=graphView();break;
    case 'Activity':
      content=activity(events)||empty('No changes or messages on this task yet.');break;
    case 'Notes':
      content=`<p>Private to this review. Task notes are omitted from messages and reports.</p>
        ${btn('taskNote',icon('edit')+'Edit note','secondary')}<p class="taskMemo">${esc(task.memo||'')}</p>`;
      break;
    default:
      content=(items.length?line('<h2>Linked findings</h2>',pager(items.length,50)):'')+
        items.slice(ui.offset,ui.offset+50).map(f=>row('select:'+f.id,'finding',f.name,
          [f.id,f.asset,f.state,f.conflicts?'Sources disagree':f.delta].join(' · '),sev(f),f.id===ui.selected)).join('')+
        absent.map(id=>row('page:History','clock',id,'Absent in latest snapshot. Review previous evidence.')).join('');
      if(!task.ids.length) content=empty('No linked findings.');
      const item=items.find(f=>f.id===ui.selected);
      if(item) content+=`<section class="taskProof"><div class="line"><h2>${esc(item.id)} · Evidence</h2>${tool('record','Source record','file')}</div>
        <p>${esc(item.impact||item.observed||'No evidence supplied.')}</p>
        ${item.expected||item.observed?`<div class="compare"><div><span>Expected</span><strong>${esc(item.expected||'—')}</strong></div><div><span>Observed</span><strong class="hot">${esc(item.observed||'—')}</strong></div></div>`:''}
        ${item.fix?'<h3>Proposed fix</h3><p>'+esc(item.fix)+'</p>':''}
        <div class="actions2">${btn('triage',icon('edit')+'Review decision','secondary')}${btn('chat:'+task.id,'Discuss '+item.id+icon('next'),'subtle')}</div></section>`;
  }
  return `<section class="page taskDetail">${line('<div class="row">'+trail+'</div>',status)}
    <div class="taskTitle"><h1>${esc(task.name)}</h1><div class="actions2">${links}</div></div>
    ${activeReview?.id===task.id?'<div class="liveRun"><span>'+esc(activeReview.run.state)+' · '+runningCount()+' active · '+activeReview.run.jobs.filter(j=>j.start).length+'/'+activeReview.run.limits.calls+' calls</span><span>Pause and stop affect queued jobs. Sent requests finish normally.</span></div>':''}
    ${tabs('taskSection',sections,ui.section,'tabs taskTabs')}
    ${ui.section==='Overview'?summary:''}
    <div class="taskBody">${content}</div></section>`;
}

function taskIndex() {
  const title=btn('task',icon('plus')+'New task','primary');
  if(!c.tasks.length&&!c.sample&&!demoOnly) return `<div class="firstPanel">
    <div><code>${esc(c.name)}</code><h1>Create your first task</h1>
    <p>Set the goals and boundaries for your agents. Attach a report now or start with a review plan.</p>
    <form class="form" id="firstTask">${taskFields()}
    <label class="fileDrop">${icon('import',21)}Attach reports · Optional<input name="files" type="file" accept=".json,.sarif" multiple></label>
    <button class="primary" type="submit">Create task ${icon('next')}</button></form></div>
    <div class="firstAside"><h2>Workspace</h2>
    ${row('page:Models','key',config.models[c.models.workers]?'Worker model':'Connect a model',config.models[c.models.workers]||(config.token?'Enter an API key or choose Ollama':'Launch the Python app to use models'))}
    ${row('page:Memory','db','Supabase and backups','Connect, save or restore encrypted projects')}
    ${row('import','file','Import existing reports','SARIF, Trivy JSON or Studio JSON')}
    ${row('restore','archive','Restore a project','Open a previous Studio backup')}
    ${row('example','mountain','Explore Aster Store','Separate example with synthetic evidence')}
    <p>Reports stay local until you send selected data to a provider. You can preview worker inputs before each run.</p></div></div>`;
  const list=orderedTasks();
  const byId=new Map(c.findings.map(f=>[f.id,f]));
  const size=40,start=ui.taskOffset||0;
  return head('Tasks',esc(c.name)+' · '+c.tasks.filter(t=>t.state!=='Done').length+' current tasks',title)+
    line(tabs('listMode',[['Current','Current'],['Completed','Completed']],ui.listMode||'Current','segments'),
      list.length>size?`<div class="row">${tool('taskPrev','Previous','back')}<code>${start+1}–${Math.min(list.length,start+size)} / ${list.length}</code>${tool('taskNext','Next','next')}</div>`:'')+
    '<div class="taskTools">'+btn('taskFilter',icon('filter')+esc([ui.taskQuery,ui.taskFilter!=='All'?ui.taskFilter:''].filter(Boolean).join(' · ')||'Search and filter'),'subtle')+
    '<code>'+list.length+' tasks</code></div>'+
    '<div class="taskList"><div class="taskGrid taskLabels"><span></span>'+btn('sort:id','ID '+icon(ui.sortAsc?'up':'down',12))+'<span>Task / Goals</span>'+
    btn('sort:state','Status '+icon('down',12))+'<span>Progress</span><span>Findings</span><span>Last run</span></div>'+
    (list.slice(start,start+size).map(t=>{
      const items=t.ids.map(id=>byId.get(id)).filter(Boolean);
      return '<div class="taskGrid">'+tool('pinTask:'+t.id,t.pinned_at?'Unpin':'Pin','bookmark',t.pinned_at?'hot':'')+
        '<code>'+t.id+'</code>'+btn('task:'+t.id,'<strong>'+esc(t.name)+'</strong><span>'+esc(t.goal||t.asset||'No goals')+'</span>','taskName')+
        '<span class="taskStatus">'+t.state+'</span><code>'+acceptedCount(t)+' / '+goalList(t).length+'</code>'+
        '<code>'+items.length+(items.some(f=>f.conflicts)?' · Check':'')+'</code>'+
        btn('openRun:'+t.id,esc(t.runs?.[0]?.state||'Sessions')+icon('right',13),'quiet')+'</div>';
    }).join('')||empty('No tasks in this view.'))+'</div>';
}
// Adapted from compareTasks and compareTaskIDs in BaaRai/ARTEX tasks/page.tsx, AGPL-3.0.
function orderedTasks(){
  const q=(ui.taskQuery||'').trim().toLowerCase();
  const list=c.tasks.filter(t=>(t.state==='Done')===(ui.listMode==='Completed')&&
    (!ui.taskFilter||ui.taskFilter==='All'||ui.taskFilter===t.state)&&
    [t.name,t.scope,t.goal,t.id].some(v=>String(v||'').toLowerCase().includes(q)));
  return list.sort((left,right)=>{
    if(!!left.pinned_at!==!!right.pinned_at)return left.pinned_at?-1:1;
    if(left.pinned_at&&left.pinned_at!==right.pinned_at)return right.pinned_at.localeCompare(left.pinned_at);
    const id=left.id.localeCompare(right.id,undefined,{numeric:true,sensitivity:'base'});
    const result=ui.sortKey==='state'?left.state.localeCompare(right.state):id;
    return result?(ui.sortAsc?result:-result):-id;
  });
}
function taskFilter(){
  modal('Filter tasks',field('taskQuery','Task, goal, scope or ID',ui.taskQuery)+
    '<label>Status'+select('taskFilter','Status',ui.listMode==='Completed'?['All','Done']:['All','Open','In progress','Absent'],ui.taskFilter)+'</label>',
    v=>{Object.assign(ui,v,{taskOffset:0});render();},'Apply filters');
}
function summaryView(rows) {
  const pending=rows.filter(engine.active);
  const gaps=pending.filter(engine.actionable);
  const conflicts=rows.filter(f=>f.conflicts);
  const jump=(title,list)=>btn('select:'+list[0]?.id,`<strong>${list.length}</strong><span>${title}</span>`,'metric',list.length?'':'disabled');
  return `<section class="page summaryView">
    ${line('<h1>Overview</h1>',tabs('mode',[['Terrain','Terrain'],['Paths','Paths'],['Bubbles','Bubbles']],ui.mode,'segments'))}
    <div class="metrics">${jump('Open findings',pending)}${jump('Incomplete evidence',gaps)}${jump('Source conflicts',conflicts)}</div>
    ${findingTable(rows,true)}
    ${line('<h2>Recent activity</h2>',tool('page:Activity log','All activity','next'))}${activity(c.events.slice(0,5))}</section>`;
}

// Each outer ring is an asset. Bubble area reflects the number of records in that severity.
function taskBubbles(items) {
  const groups=assetGroups(items);
  if(!groups.length) return empty('Add evidence to this task to see its assets.');
  const colors=['#e95141','#fa825b','#d8af66','#70b8b2','#859bbd','#999999'];
  const page=groups.slice(ui.bubbleOffset,ui.bubbleOffset+5);
  const max=Math.max(...page.map(([,group])=>group.length));
  const legend=engine.levels.map((level,i)=>items.some(f=>f.level===level)?
    `<span><i style="background:${colors[i]}"></i>${level}</span>`:'').join('');
  const circles=page.map(([asset,group],index)=>{
    const sectors=engine.levels.map((level,i)=>({color:colors[i],level,list:group.filter(f=>f.level===level)})).filter(s=>s.list.length);
    const scale=sectors.length===1?38:sectors.length===2?24:sectors.length<=4?19:14;
    const dots=sectors.map(({color,level,list},i)=>{
      const angle=Math.PI*2*i/sectors.length-Math.PI/2,d=sectors.length===1?0:sectors.length===2?26:31;
      const x=50+d*Math.cos(angle),y=50+d*Math.sin(angle);
      const size=2*scale*(.52+.48*Math.sqrt(list.length/group.length));
      return btn('cluster:'+index+'-'+level,String(list.length),'clusterDot',
        `style="left:${x}%;top:${y}%;width:${size}%;background:${color}" aria-label="${esc(asset)} · ${level} · ${list.length}" title="${level} · ${list.length}"`);
    }).join('');
    return `<div class="cluster"><div class="clusterRing" style="width:${65+35*Math.sqrt(group.length/max)}%">${dots}</div>
      ${btn('bubble:'+index,esc(clipped(asset,25))+' · '+group.length,'quiet')}</div>`;
  }).join('');
  return line('<h2>Findings by asset</h2>',pager(groups.length,5,true))+`<div class="clusterLegend">${legend}</div>
    <div class="clusterMap">${circles}</div><p>Select a bubble to inspect its findings or an asset to see every severity.</p>`+
    page.map(([asset,group])=>row('taskAsset:'+group[0].id,'team',asset,group.filter(engine.active).length+' open · Show in Explore Graph')).join('');
}
