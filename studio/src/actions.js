'use strict';
const dialog=$('#dialog');
let onSubmit;
function modal(title,body,handler,label='Save') {
  onSubmit=handler;
  dialog.innerHTML=line('<h2 id="modalName">'+esc(title)+'</h2>',tool('close','Close dialog','close'))+
    (handler?`<form class="form" id="editForm">${body}<div role="alert" id="error"></div><button class="primary" type="submit">${label}</button></form>`:body);
  if(!dialog.open) dialog.showModal();
  dialog.querySelector('input:not([type=checkbox]),textarea,select')?.focus();
}
function navigate(page) {
  if(page==='Models')ui.returnTask=currentTask()?.id;
  Object.assign(ui,{page,taskId:null,zoom:0,branch:false,drawer:false,menu:false,expanded:false,tab:page==='Chat'?'Chat':'Evidence',offset:0,bubbleOffset:0});
  if(page==='Overview') ui.selected=filtered()[0]?.id;
  if(page==='Overview') ui.mode='Summary';
  if(page==='Tasks') {ui.listMode='Current';ui.taskOffset=0;ui.taskQuery='';ui.taskFilter='All';}
  if(page==='Coverage'||page==='Tasks') clearFilters();
  render();
  if($('.page')) $('.page').scrollTop=0;
  $('#main').focus({preventScroll:true});
  window.scrollTo(0,0);
}
function pick(id) {
  const pos=workingRows().findIndex(f=>f.id===id);
  if(pos<0) return;
  if(ui.page==='Chat') ui.page='Overview';
  if(currentTask()&&ui.section==='Sessions')ui.section='Findings';
  const size=ui.page==='Overview'?5:50;
  Object.assign(ui,{selected:id,tab:'Evidence',drawer:true,expanded:false,offset:Math.floor(pos/size)*size});
  render(); $('.inspectHead h2')?.focus({preventScroll:true});
}
function focusFinding(id) {
  Object.assign(ui,{query:'',filter:'All',asset:'',page:'Overview',mode:'Summary'});
  pick(id);
}
function openChat(role) {
  if(currentTask() && [currentTask().id,currentTask().id+'/planner'].includes(role)) return selectSession(role.endsWith('/planner')?'planner':'main');
  if(ui.page==='Tasks'&&!currentTask()) ui.page='Chat';
  if(!threadOptions().some(([id])=>id===role)) role='main';
  Object.assign(ui,{thread:role,tab:'Chat',drawer:true,expanded:false,menu:false});
  render(true);
  $('.composer textarea')?.focus({preventScroll:true});
}
function clearFilters() {
  Object.assign(ui,{query:'',filter:'All',asset:'',offset:0,bubbleOffset:0,selected:c.findings[0]?.id});
}
function locked() {
  return ui.run || busy.size || bot || activeReview;
}
function brief(edit,after) {
  if (!edit && (locked() || demoOnly)) return modal('New review','<p>'+(demoOnly?'Use the local app to start your own review.':'Finish active work and disconnect Telegram before switching projects.')+'</p>');
  const p=edit?c:{};
  modal(edit?'Review brief':'New review', field('name','Project',p.name,'required maxlength="100" placeholder="Project name"')+
    field('goal','Goal',p.goal,'placeholder="What outcome do you want?" maxlength="3000"',true)+
    field('scope','Scope and constraints',p.scope,'placeholder="Optional" maxlength="3000"',true), values=>{
      if(!values.name) throw Error('Name this project first.');
      if(edit) Object.assign(c,values);
      else activate(createProject(values));
      log('Studio',edit?'Brief updated.':'Review ready for evidence.'); save(); render();
      if(after) after();
    },edit?'Save brief':'Create review');
}
function addFinding() {
  if(activeReview)return notice('Finish the running review before adding a record.');
  if(c.sample&&!demoOnly) return brief(false,addFinding);
  const task=currentTask();
  modal('Add finding',field('name','Title','','required maxlength="240"')+field('asset','Asset','','required maxlength="180"')+
    '<label>Severity'+select('level','Severity',engine.levels,'Unknown')+'</label>'+
    field('impact','Evidence','','required',true)+field('expected','Expected')+field('observed','Observed')+field('fix','Proposed fix'),
    values=>{
      const batch=engine.parse({findings:[{...values,fingerprint:uid()}]},'Manual entry');
      commitReview([batch],true,task);
      if(task) return openTask(task.id);
      focusFinding(c.findings.find(f=>f.identity===batch.rows[0].identity).id);
    },'Add finding');
}
function openImport() {
  if(demoOnly) return modal('Import reports','<p>Open the local version to use your own reports.</p>');
  if(c.sample) return brief(false,openImport);
  if(activeReview)return notice('Finish the running review before importing.');
  if(briefing) return notice('Wait for the current briefing to finish.');
  if(ui.run) return navigate('Agents');
  const task=currentTask();
  modal(task?'Import into '+task.id:'Import reports',`<p>Choose one or more files. Studio reads the records in this browser.</p>
    <label>SARIF, Trivy JSON or Studio JSON<input type="file" name="files" accept=".json,.sarif,.sarif.json" multiple required></label>
    <label>Import mode${select('mode','Import mode',[['add','Add to current findings'],['replace','Compare a full snapshot']],c.findings.length?'add':'replace')}</label>
    <p>${task?'A snapshot replaces imports for this task only.':'A workspace snapshot preserves task-specific imports.'} Previous evidence stays in History.</p>`,
    (v,form)=>{void importFiles([...form.elements.files.files],v.mode==='add',task);},'Start review');
}
function taskFields(t={}) {
  return field('name','Task name',t.name,'required maxlength="200"')+
    field('goal','Goals · Objetivos',t.goal,'rows="3" maxlength="6000" placeholder="Write one goal per line. Reference a finding with SEC-001."',true)+
    field('scope','Scope and limitations · Alcance y limitaciones',t.scope,'maxlength="4000" rows="2" placeholder="Write your own boundaries here"',true)+reviewFields(t);
}
function taskDialog(id,edit=false) {
  if(id&&!edit) return openTask(id);
  if(c.sample&&!demoOnly&&!edit) return brief(false,()=>taskDialog());
  const task=edit?currentTask():null;
  modal(task?'Edit task':'New task',taskFields(task||{})+(edit||demoOnly?'':
    '<label>Attach reports (optional)<input name="files" type="file" accept=".json,.sarif" multiple></label>')+
    (edit||!c.findings.length?'':'<label>Link existing evidence'+select('related','Related finding',[['','None'],['all','All current findings'],...c.findings.map(f=>[f.id,f.id+' · '+f.name])],'')+'</label>'),
    (v,form)=>saveTask(v,task,[...(form?.elements.files?.files||[])]),task?'Save changes':'Create task');
}
function saveTask({name,goal='',scope='',related,...settings},task,files=[]) {
  if(!name) throw Error('Name the task.');
  if(activeReview&&activeReview.id===task?.id) throw Error('Stop the review before editing its brief.');
  const limits=readLimits(settings,task?.limits);
  if(files.length&&(ui.run||briefing||activeReview)) throw Error('Finish the current import or briefing first.');
  if(!task) {
    task={id:'T-'+ ++c.taskNo,state:'Open',manual:true,ids:related==='all'?c.findings.map(f=>f.id):related?[related]:[]};
    c.tasks.unshift(task);
    log(task.id,'Task created.');
  } else log(task.id,'Brief updated.');
  if(task.goal!==goal||task.scope!==scope)task.accepted=[];
  Object.assign(task,{name,goal,scope,limits});save();openTask(task.id);
  if(files.length) void importFiles(files,true,task);
}
function searchDialog() {
  modal('Search Studio',`<div class="form"><input id="searchBox" aria-label="Search" placeholder="Findings, assets, pages or tasks…" type="search"><div id="results"></div></div>`);
  function refresh() {
    const term=$('#searchBox').value.toLowerCase();
    const matches=s=>s.toLowerCase().includes(term);
    const pages=navGroups.flatMap(([,items])=>items).filter(([name])=>matches(name)).map(([name,sym])=>row('page:'+name,sym,name,'Page'));
    const findings=c.findings.filter(f=>matches([f.id,f.name,f.asset,f.rule].join(' '))).slice(0,25).map(f=>row('focus:'+f.id,'finding',f.name,f.id+' · '+f.asset));
    const tasks=c.tasks.filter(t=>matches(t.name+' '+t.id)).slice(0,15).map(t=>row('task:'+t.id,'list',t.name,t.id));
    $('#results').innerHTML=[...findings,...tasks,...pages].join('') || empty('No matches.');
  }
  $('#searchBox').addEventListener('input',refresh);refresh();
}
function download(format) {
  const body=format==='studio.json'?projectBackup(c):format==='md'?report(currentTask()):JSON.stringify({name:c.name,goal:c.goal,scope:c.scope,sample:c.sample,findings:c.findings},null,2);
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([body],{type:format==='md'?'text/markdown':'application/json'}));
  a.download='shokunin-'+(currentTask()?.id||c.name).replace(/[^a-z0-9_-]+/gi,'-')+'.'+format;
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
function action(value) {
  const [key,arg]=value.split(':');
  const f=selected(),rows=workingRows();
  const pos=rows.indexOf(f);
  if(dialog.open) dialog.close();
  if(!['expand','inspectNode','mapZoom','journey','graphExport','graphPage','graphStep','branch','zoom','fold','close'].includes(key))ui.graphWide=false;
  switch(key) {
    case 'close':return;
    case 'inspectNode':return inspectNode(Number(arg));
    case 'newSession':return newSession();
    case 'recallSettings':return memoryOptions();
    case 'remember':return memoryDialog(arg);
    case 'rememberChat':return memoryDialog(undefined,threadLabel(ui.thread),c.chats[ui.thread][Number(arg)].text);
    case 'rememberJob':{
      const job=latestRun(currentTask()).jobs[Number(ui.session)];
      return memoryDialog(undefined,clipped(job.title,60),job.answer);
    }
    case 'forgetMemory':return modal('Remove this memory?','<p>New requests will omit it. Existing chats, runs and backups stay unchanged.</p>',()=>{
      c.memory.splice(Number(arg),1);save();render();
    },'Remove');
    case 'cloudLogin':return cloudLogin();
    case 'cloudSetup':return cloudSetup();
    case 'cloudCopy':return void navigator.clipboard.writeText(cloudDDL).then(()=>notice('SQL copied.')).catch(()=>{cloudSetup();notice('Select the SQL and copy it manually.');});
    case 'cloudLogout':return void cloudLogout();
    case 'cloudList':return void cloudVersions(Number(arg||0));
    case 'cloudSave':return vaultPrompt(null,true);
    case 'cloudRead':return vaultPrompt(arg,true);
    case 'vaultSave':return vaultPrompt();
    case 'vaultList':return void vaultList(arg?Number(arg):undefined);
    case 'vaultRead':return vaultPrompt(Number(arg));
    case 'connect':return connectModel(arg);
    case 'forget':return modal('Disconnect '+catalog[arg][0]+'?', '<p>Remove this connection for all open tabs. Environment profiles return at restart.</p>',()=>void updateProfile({provider:arg,remove:true}),'Disconnect');
    case 'probe':return probeModel(arg);
    case 'session':return selectSession(arg);
    case 'review':return prepareReview();
    case 'fresh':return prepareReview(true);
    case 'hold':return controlReview(arg);
    case 'goal':return toggleGoal(Number(arg));
    case 'runIndex':ui.runIndex=Number(arg);ui.session='0';break;
    case 'openRun':openTask(arg);return selectSession(currentTask()?.runs?.length?'0':'main');
    case 'journey':ui.mapMode=arg;ui.camera=null;ui.drawer=false;break;
    case 'mapZoom':return mapZoom(arg);
    case 'fold':ui.fold=!ui.fold;ui.camera=null;break;
    case 'goalNode':return showGoal(Number(arg));
    case 'jobNode':ui.section='Sessions';return selectSession(arg);
    case 'sort':ui.sortAsc=ui.sortKey===arg?!ui.sortAsc:true;ui.sortKey=arg;ui.taskOffset=0;break;
    case 'pinTask':{
      const task=c.tasks.find(t=>t.id===arg);
      task.pinned_at=task.pinned_at?'':now();save();break;
    }
    case 'taskFilter':return taskFilter();
    case 'theme':{
      const root=document.documentElement;
      root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';
      try { if(!demoOnly) localStorage.setItem('studio.light',root.dataset.theme==='light'?'yes':'no'); } catch {}
      break;
    }
    case 'menu':
      if(matchMedia('(max-width:1220px)').matches) ui.menu=!ui.menu;
      else ui.slim=!ui.slim;
      break;
    case 'page':return navigate(arg);
    case 'hide':ui.drawer=false;ui.menu=false;break;
    case 'expand':{
      if(currentTask()&&ui.section==='Graph'){
        ui.graphWide=!ui.graphWide;ui.drawer=false;
      }else ui.expanded=!ui.expanded;
      break;
    }
    case 'mode':ui.mode=arg;ui.bubbleOffset=0;break;
    case 'select':return pick(arg);
    case 'focus':return focusFinding(arg);
    case 'cluster':{
      const [index,level]=arg.split('-');
      const [asset,group]=assetGroups(rows)[ui.bubbleOffset+Number(index)];
      return modal(asset+' · '+level,group.filter(f=>f.level===level).map(f=>row('select:'+f.id,'finding',f.name,f.id,sev(f))).join(''));
    }
    case 'bubble':{
      const group=assetGroups(rows)[ui.bubbleOffset+Number(arg)];
      return modal(group[0],group[1].map(item=>row('select:'+item.id,'finding',item.name,item.id,sev(item))).join('')+
        btn((currentTask()?'taskAsset:':'asset:')+group[1][0].id,currentTask()?'Focus in Explore Graph':'Filter by this asset','secondary wide'));
    }
    case 'bubbleNext':case 'bubblePrev':{
      const n=Math.ceil(assetGroups(rows).length/5);
      ui.bubbleOffset=((ui.bubbleOffset/5+(key==='bubbleNext'?1:-1)+n)%n)*5;break;
    }
    case 'asset':
      clearFilters();ui.asset=c.findings.find(item=>item.id===arg).asset;ui.selected=arg;
      return navigate('Findings');
    case 'down':case 'up':return pick(rows[(pos+(key==='down'?1:-1)+rows.length)%rows.length]?.id);
    case 'prev':case 'next':{
      const size=ui.page==='Overview'?5:50;
      const n=Math.ceil(rows.length/size);
      ui.offset=((ui.offset/size+(key==='next'?1:-1)+n)%n)*size;
      ui.selected=rows[ui.offset]?.id;
      if($('.page')) $('.page').scrollTop=0;
      break;
    }
    case 'tab':
      if(arg==='Chat') return openChat(currentTask()?.id||'main');
      ui.tab=arg;break;
    case 'chat':return openChat(arg);
    case 'briefing':{
      const profiles=['main','planner'].map(role=>threadLabel(role)+' · '+(config.models[providerFor(role)]||providerFor(role)));
      return modal('Run briefing',`<p>Get a summary and a prioritized plan in parallel. Each connected provider receives the review brief, up to 12 findings, 25 tasks and eight recent turns. Local commands stay on this device.</p><pre class="recordCode">${esc(profiles.join('\n'))}</pre>`,()=>{void runBriefing();},'Run both');
    }
    case 'prompt':return void ask(ui.thread,arg);
    case 'search':return searchDialog();
    case 'sample':return modal('Aster Store','<p>This project contains synthetic findings. Create a separate review for your own files.</p>'+(demoOnly?'':newButton()));
    case 'new':return brief(false);
    case 'brief':return brief(true);
    case 'add':return addFinding();
    case 'import':return openImport();
    case 'switch':return modal('Reviews',projects.map((p,i)=>row('activate:'+i,'cube',p.name,p.sample?'Example':p.findings.length+' findings','',p===c)).join('')+(demoOnly?'':newButton()));
    case 'activate':
      if(locked()) return notice('Finish active work and disconnect Telegram to switch reviews.');
      return activate(projects[Number(arg)]);
    case 'remove':
      if(locked()||c.sample) return notice('Finish active work and disconnect Telegram first.');
      return modal('Delete this review?','<p>All local findings, tasks, notes and chats for '+esc(c.name)+' will be removed. This cannot be undone.</p>',()=>{
        const old=c;
        if(database) {
          const tx=database.transaction('projects','readwrite');
          tx.objectStore('projects').delete(old.key);
          tx.onabort=()=>notice('Could not delete the saved review.');
        }
        projects=projects.filter(p=>p!==old);
        activate(projects[0]);
      },'Delete review');
    case 'task':return taskDialog(arg);
    case 'editTask':return taskDialog(null,true);
    case 'listMode':ui.taskQuery='';ui.taskFilter='All';ui.listMode=arg;ui.taskOffset=0;break;
    case 'taskNext':case 'taskPrev':{
      const pages=Math.ceil(orderedTasks().length/40);
      ui.taskOffset=(((ui.taskOffset||0)/40+(key==='taskNext'?1:-1)+pages)%pages)*40;break;
    }
    case 'example':
      if(locked()) return notice('Finish current work before switching.');
      return activate(projects.find(p=>p.sample));
    case 'taskAsset':ui.mapMode='evidence';ui.selected=arg;ui.section='Graph';ui.branch=true;break;
    case 'taskBubbles':ui.bubbleOffset=0;ui.section='Bubbles';break;
    case 'taskSection':
      ui.graphWide=false;ui.section=arg;ui.drawer=false;ui.camera=null;if(arg==='Sessions')return selectSession(ui.session||'main');ui.offset=0;ui.expanded=false;ui.bubbleOffset=0;ui.branch=false;ui.zoom=matchMedia('(max-width:640px)').matches?100:0;
      if($('.page')) $('.page').scrollTop=0;
      break;
    case 'taskNote':{
      const task=currentTask();
      return modal('Task note',field('memo','Note',task.memo,'maxlength="10000"',true),v=>{
        task.memo=v.memo;log(task.id,'Task note updated.');save();render();
      });
    }
    case 'ref':
      if(currentTask()?.ids.includes(arg))return pick(arg);
      return focusFinding(arg);
    case 'graphRecord':
      ui.selected=arg;render();return action('record');
    case 'graphTasks':ui.section='Findings';ui.selected=arg;return pick(arg);
    case 'graphAsset':ui.selected=arg;ui.branch=true;ui.tab='Evidence';break;
    case 'branch':ui.branch=arg==='one';break;
    case 'zoom':ui.zoom=arg==='fit'?0:Math.min(250,Math.max(50,(ui.zoom||100)+(arg==='in'?25:-25)));break;
    case 'graphExport':return graphDownload();
    case 'graphStep':case 'graphPage':return graphMove(key,arg);
    case 'note':return modal('Private note',field('text','Note',c.notes[arg]?.text,'required',true),v=>{
      if(!v.text) throw Error('Enter a note.');
      const note={text:v.text,time:now()};
      if(arg!==undefined) c.notes[arg]=note; else c.notes.unshift(note);
      log('Notebook','Note saved.');save();render();
    });
    case 'cancel':
      if(ui.run) {ui.run.cancelled=true;for(const cancel of ui.run.workers.values()) cancel();}
      break;
    case 'resetFilter':clearFilters();break;
    case 'filter':return modal('Filter findings',field('query','Search',ui.query)+
      '<label>Severity, decision or change'+select('filter','Filter',['All',...engine.levels,...engine.states,'New','Repeated','Reopened','Changed','Retained','Conflicting sources'],ui.filter)+'</label>'+
      '<label>Asset'+select('asset','Asset',[['','All assets'],...assetGroups(c.findings).map(([v])=>v)],ui.asset)+'</label>',
      v=>{clearFilters();Object.assign(ui,v);ui.selected=filtered()[0]?.id;render();},'Apply filters');
    case 'record':return modal(f.id,`<pre class="recordCode">${esc(JSON.stringify(f,null,2))}</pre>`);
    case 'legend':return modal('Reading the map','<p>Terrain shows five findings per page, ordered by open status and severity. Heights show order within the page. Unlabelled peaks are background.</p><p>Paths follow the source to the asset and evidence. Bubble size follows the number of records. Orange dots represent high or critical findings. Each ring shows up to 40 dots.</p>');
    case 'triage':return modal('Review '+f.id,'<label>Decision'+select('state','Decision',engine.states,f.state)+'</label>'+
      field('owner','Owner',f.owner,'maxlength="160"')+field('note','Review note',f.note,'',true),v=>{
      const wasOpen=engine.active(f);
      Object.assign(f,v);c.findings.sort(engine.order);syncTasks(c);
      if(!wasOpen&&engine.active(f)) {
        const task=c.tasks.find(t=>!t.manual&&t.asset===f.asset);
        if(task?.state==='Done') task.state='Open';
      }
      log('Reviewer',f.id+' · '+f.state);save();
      if(!currentTask()&&!filtered().includes(f)) clearFilters();
      pick(f.id);
    });
    case 'snapshot':return modal('Import details',snapshotDetails(Number(arg)));
    case 'backup':return modal('Save project backup','<p>This file contains private notes, messages and historical evidence in plain text. Store it privately.</p>',
      ()=>download('studio.json'),'Save backup');
    case 'restore':return modal('Restore backup','<p>This creates a separate project. The current review will be kept.</p><label>Studio backup<input type="file" name="archive" required accept=".json"></label>',
      (v,form)=>{void restoreBackup(form.elements.archive.files[0]);},'Restore as copy');
    case 'download':return download(arg);
    case 'bot':return void toggleBot();
    case 'test':return modal('Send a test to '+arg+'?','<p>Only the words “Shokunin Studio · Connection test” will be sent.</p>',
      ()=>{api('alerts',{channel:arg,kind:'test'}).then(()=>notice('Test sent.')).catch(e=>notice(e.message));},'Send test');
  }
  render();
}

document.addEventListener('click',event=>{
  const button=event.target.closest('[data-action]');
  if(button && !button.disabled) action(button.dataset.action);
});
document.addEventListener('input',e=>{
  if(e.target.name==='question') ui.drafts[ui.thread]=e.target.value;
});
document.addEventListener('change',e=>{
  const {name,value,checked}=e.target;
  if(name==='historyRun')return action('runIndex:'+value);
  if(name==='taskState') return taskStatus(value);
  if(name==='thread') return openChat(value);
  if(name==='channel') c.alerts=checked?[...new Set([...c.alerts,value])]:c.alerts.filter(k=>k!==value);
  else if(name==='errors') c.errors=checked;
  else if(name==='threshold') c.threshold=value;
  else if(name?.startsWith('profile-')) c.models[name.slice(8)]=value;
  else return;
  save();render();notice('Settings saved for this review.');
});
document.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.target;
  if(form.id==='firstTask') {
    try {
      const v=Object.fromEntries([...new FormData(form)].filter(([,v])=>typeof v==='string').map(([k,v])=>[k,v.trim()]));
      saveTask(v,null,[...form.elements.files.files]);
    } catch(error){notice(error.message);}
  } else if(form.id==='messageForm') {
    const q=form.elements.question.value.trim();
    if(q && !busy.has(ui.thread)) { ui.drafts[ui.thread]='';void ask(ui.thread,q); }
  } else if(form.id==='editForm') {
    try {
      const values=Object.fromEntries([...new FormData(form)].filter(([,v])=>typeof v==='string').map(([k,v])=>[k,v.trim()]));
      const handler=onSubmit;
      handler(values,form);
      if(onSubmit===handler) dialog.close();
    } catch(error) { $('#error').textContent=error.message; }
  }
});
document.addEventListener('keydown',e=>{
  if(dialog.open || e.isComposing) return;
  if(e.target.matches?.('.graphNode') && ['Enter',' '].includes(e.key)) {
    e.preventDefault();return action(e.target.dataset.action);
  }
  if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='k') { e.preventDefault();searchDialog(); }
  else if(e.key==='Escape') {ui.graphWide=false;ui.menu=false;ui.drawer=false;ui.expanded=false;render();}
  else if(e.target.name==='question' && e.key==='Enter' && !e.shiftKey) {e.preventDefault();e.target.form.requestSubmit();}
});
for(const q of ['(max-width:930px)','(max-width:1220px)']) {
  matchMedia(q).addEventListener('change',()=>{ui.menu=false;ui.drawer=false;if(c)render();});
}
if(demoOnly) {
  try {
    const parentRoot=window.parent.document.documentElement;
    if(parentRoot!==document.documentElement) {
      const sync=()=>{document.documentElement.dataset.theme=parentRoot.dataset.theme||'dark';if(c)render();};
      new MutationObserver(sync).observe(parentRoot,{attributes:true,attributeFilter:['data-theme']});sync();
    }
  } catch {}
}
boot().catch(error=>{notice('Could not open Studio. '+error.message);});
