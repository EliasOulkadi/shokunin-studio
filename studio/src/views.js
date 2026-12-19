'use strict';
Object.assign(symbols,{
  chat:'M4 4h16v13H9l-5 4V4ZM8 9h8m-8 4h5',
  bubbles:'M13 13a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM21 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm0 11a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  bell:'M4 17h16l-2-3V9a6 6 0 0 0-12 0v5Zm6 3a3 3 0 0 0 4 0M12 2V1',
  import:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5'
});
const esc = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const icon = (id,size=17)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${symbols[id]}"/></svg>`;
const btn = (act,html,cls='',attrs='')=>`<button type="button" class="${cls}" data-action="${esc(act)}" ${attrs}>${html}</button>`;
const tool = (act,label,symbol,cls='')=>btn(act,icon(symbol),'tool '+cls,`aria-label="${esc(label)}" title="${esc(label)}"`);
const line = (left,right='')=>`<div class="line">${left}${right}</div>`;
const stamp = t=>`<time datetime="${esc(t)}" title="${new Date(t).toLocaleString()}">${new Date(t).toLocaleTimeString('en-GB')}</time>`;
const pressed = yes=>`aria-pressed="${Boolean(yes)}"`;
const select = (name,label,list,value)=>`<select aria-label="${label}" name="${name}">${list.map(entry=>{
  const [key,title]=Array.isArray(entry)?entry:[entry,entry];
  return `<option value="${esc(key)}" ${value===key?'selected':''}>${esc(title)}</option>`;
}).join('')}</select>`;
const field = (name,label,value='',attrs='',multi=false)=>`<label>${label}${multi?
  `<textarea name="${name}" ${attrs}>${esc(value)}</textarea>`:`<input name="${name}" value="${esc(value)}" ${attrs}>`}</label>`;
const empty = text=>`<div class="empty">${text}</div>`;
const sev = f=>`<span class="severity ${f.level}"><i aria-hidden="true"><b></b><b></b><b></b></i>${f.level}</span>`;
const state = f=>`<span class="status">${icon(f.state==='In review'?'clock':'verified',15)}${f.state}</span>`;
const row = (action,symbol,title,sub,extra='',active=false)=>btn(action,icon(symbol)+
  `<span class="grow"><strong>${esc(title)}</strong><span>${esc(sub)}</span></span>${extra}${icon('right',15)}`,'itemRow',pressed(active));
const head = (title,description='',action='')=>`<div class="pagehead">${line('<h1>'+title+'</h1>',action)}<p>${description}</p></div>`;
const newButton = ()=>btn('new',icon('plus',16)+'New review','primary');
const loadButton = ()=>btn('import',icon('import')+'Import','secondary',ui.run?'disabled':'');
const tabs = (act,list,value,cls)=>`<div class="${cls}">${list.map(([name,html])=>btn(act+':'+name,html,'',pressed(value===name))).join('')}</div>`;
const clipped = (s,max=19)=>s.length>max?s.slice(0,max-1)+'…':s;
const navGroups = [
  ['Workspace',[['Overview','grid'],['Chat','chat'],['Tasks','list'],['Findings','finding'],['Assets','cube']]],
  ['Review',[['Coverage','grid'],['History','clock'],['Memory','db'],['Activity log','wave'],['Notebook','notes'],['Reports','file']]],
  ['Configuration',[['Models','stack'],['Agents','users'],['Notifications','bell']]]
];
function header() {
  const light=document.documentElement.dataset.theme==='light';
  return `<div class="brand"><img src="seal.svg" width="27" height="27" alt=""><span>Shokunin Studio</span><em>/</em><strong>Security</strong></div>
    ${tool('menu','Toggle navigation','panel','railToggle')}
    ${btn('switch',icon('cube')+'<span>'+esc(c.name)+'</span>'+icon('down',13),'project')}
    <div class="utils">${btn('search',icon('search')+'<span>Search</span><kbd>Ctrl K</kbd>','searchBtn','aria-label="Search"')}
    ${storageIssue?btn('page:Reports','Unsaved','quiet hot','title="'+esc(storageIssue)+'"'):''}
    ${c.sample?btn('sample','Example data','quiet example'):loadButton()}
    ${demoOnly?'':newButton()}${tool('theme','Switch theme',light?'moon':'sun')}</div>`;
}
function rail() {
  const counts={'Findings':c.findings.length,'Tasks':c.tasks.filter(t=>t.state!=='Done').length,
    'Agents':busy.size+(ui.run?.busy.size||0)+runningCount(),'Notebook':c.notes.length,'History':c.history.length};
  function nav([name,symbol]) {
    const count=counts[name]||'';
    return btn('page:'+name,icon(symbol)+'<span>'+name+'</span>'+(count?`<small>${count}</small>`:''),
      'navRow',`aria-label="${name}" title="${name}" ${ui.page===name?'aria-current="page"':''}`);
  }
  return `<nav class="railNav" aria-label="Workspace">${navGroups.map(([group,items])=>
    `<div><h3>${group}</h3>${items.map(nav).join('')}</div>`).join('')}
    <div class="bottomRail">${btn('page:Agents',icon('pulse')+`<span>${counts.Agents?counts.Agents+' working':config.token?'Service online':'Local review'}</span>`,'navRow runtime'+(counts.Agents?' hot':''),'aria-label="Agent status"')}
    ${nav(['Settings','settings'])}</div></nav>`;
}
function filtered() {
  const q=ui.query.toLowerCase();
  return c.findings.filter(f=>(ui.filter==='All'||ui.filter==='Conflicting sources'&&f.conflicts||[f.level,f.state,f.delta].includes(ui.filter)) &&
    (!ui.asset || f.asset===ui.asset) && (!q || [f.asset,f.id,f.rule,f.name,f.owner,f.location,...f.sources].some(v=>v?.toLowerCase().includes(q))));
}
function assetGroups(rows) {
  const assets=new Map();
  for (const f of rows) {
    if(!assets.has(f.asset)) assets.set(f.asset,[]);
    assets.get(f.asset).push(f);
  }
  return [...assets];
}
function pager(total,size,bubbles=false) {
  if(total<=size) return '';
  return `<div class="row">${tool(bubbles?'bubblePrev':'prev','Previous page','back')}<code>${Math.floor((bubbles?ui.bubbleOffset:ui.offset)/size)+1}/${Math.ceil(total/size)}</code>${tool(bubbles?'bubbleNext':'next','Next page','next')}</div>`;
}
function findingTable(rows,overview) {
  const size=overview?5:50;
  const visible=rows.slice(ui.offset,ui.offset+size);
  const title=overview?`<h2>Findings <span class="count">${rows.length}</span></h2>`:`<h1>Findings</h1>`;
  const filterActive=ui.asset||ui.query||ui.filter!=='All';
  const actions=`<div class="row">${pager(rows.length,size)}
    ${filterActive?tool('resetFilter','Clear filters','reset'):''}
    ${btn('filter',icon('filter',15)+(filterActive?'Filtered':'Filter'),'subtle'+(filterActive?' hot':''))}
    ${overview?tool('page:Findings','Open all findings','next'):tool('add','Add finding','plus')}</div>`;
  return `<section class="list">${line(title,actions)}
    ${visible.length?`<table class="fTable"><thead><tr><th>Severity</th><th>Finding</th><th>Asset</th><th>Status</th><th></th></tr></thead>
    <tbody>${visible.map(f=>`<tr class="${f.id===ui.selected?'current':''}" data-action="select:${f.id}">
      <td>${sev(f)}</td><td>${btn('select:'+f.id,esc(f.name),'name')}</td><td><code>${esc(f.asset)}</code></td>
      <td>${state(f)}</td><td>${icon('right',14)}</td></tr>`).join('')}</tbody></table>`:
    empty(filterActive?'No matches. '+btn('resetFilter','Clear filters','textLink'):'No findings in this review.')}</section>`;
}
function terrain(rows) {
  return `<div class="land"><canvas aria-hidden="true"></canvas>${rows.map((f,i)=>{
    const [x,y]=summitPos(summits[i]);
    return btn('select:'+f.id,`<i></i><span><code>#${ui.offset+i+1}</code>${esc(clipped(f.asset,15))}</span>`,
      'pin '+(i>2?'under':''),`style="left:${x}%;top:${y}%" title="${esc(f.name)}" ${pressed(ui.selected===f.id)}`);
  }).join('')}</div>`;
}
function pathRows(rows) {
  return `<div class="paths">${rows.map(f=>btn('select:'+f.id,
    (f.trail || [f.format,f.asset,f.id]).map((v,i)=>`<span title="${esc(v)}">${icon(['box','cube','file'][i],15)}<b>${esc(v)}</b></span>`).join(''),'pathRow',pressed(ui.selected===f.id))).join('')}</div>`;
}
function bubbleMap(rows) {
  const groups=assetGroups(rows);
  const page=groups.slice(ui.bubbleOffset,ui.bubbleOffset+5);
  const max=groups.reduce((n,[,items])=>Math.max(n,items.length),1);
  const slots=[[[50,50]],[[30,50],[70,50]],[[22,56],[50,32],[78,60]],
    [[19,40],[43,65],[65,31],[83,65]],[[16,47],[35,70],[50,31],[68,65],[85,36]]][page.length-1];
  if(!slots) return '';
  const circles=page.map(([asset,items],i)=>{
    const [x,y]=slots[i],focus=items.some(f=>f.id===ui.selected);
    const radius=30+Math.round(34*Math.sqrt(items.length/max));
    const total=items.length;
    const dots=items.slice(0,40).map((f,n)=>{
      const a=n*Math.PI*2/Math.min(total,40),r=radius+10;
      return `<circle cx="${80+r*Math.sin(a)}" cy="${80-r*Math.cos(a)}" r="3" class="${f.level}"/>`;
    }).join('');
    return btn('bubble:'+i,`<svg viewBox="0 0 160 160" aria-hidden="true"><circle class="disc" cx="80" cy="80" r="${radius}"/>${dots}</svg>
      <strong>${total}</strong><span>${esc(clipped(asset,18))}</span>`,'orb',
      `title="${esc(asset)} · ${total} findings" style="left:${x}%;top:${y}%" ${pressed(focus)}`);
  }).join('');
  return `<div class="orbits">${circles}</div>`;
}
function overview(rows) {
  if(!c.findings.length) return `<div class="left start"><div><h1>${esc(c.name)}</h1>
    <p>${esc(c.goal || 'Start a security review with a report or your own observation.')}</p>
    <div class="actions2">${loadButton()}${btn('add',icon('plus')+'Add finding','secondary')}</div>
    <p>SARIF, Trivy JSON or Studio JSON. Files are read in this browser.</p></div><canvas aria-hidden="true"></canvas></div>`;
  if(ui.mode==='Summary')return summaryView(rows);
  const bubble=ui.mode==='Bubbles';
  const slice=rows.slice(ui.offset,ui.offset+5);
  const maps=[['Summary','Summary'],['Terrain',icon('mountain',15)+'Terrain'],['Paths',icon('path',15)+'Paths'],['Bubbles',icon('bubbles',15)+'Bubbles']];
  const caption={Terrain:'Height shows priority on this page',Paths:'Source, asset and evidence',Bubbles:'Size shows findings per asset'};
  const title={Terrain:'Exposure map',Paths:'Evidence paths',Bubbles:'Asset clusters'};
  return `<div class="left"><section class="map"><div class="mapHead"><div><h1>${title[ui.mode]}</h1>
    ${btn('brief',icon('stack',15)+esc(clipped(c.name,24))+' '+icon('down',13),'scope')}</div>
    <div class="row switches">${tabs('mode',maps,ui.mode,'segments')}${tool('expand',ui.expanded?'Exit map':'Expand map',ui.expanded?'unfit':'fit')}</div></div>
    ${!rows.length?'':bubble?bubbleMap(rows):ui.mode==='Terrain'?terrain(slice):pathRows(slice)}
    <div class="mapFoot">${btn('legend',icon('info',15)+caption[ui.mode],'quiet')}
    ${bubble?pager(assetGroups(rows).length,5,true):ui.expanded?pager(rows.length,5):''}</div></section>
    ${ui.expanded?'':findingTable(rows,true)}</div>`;
}
function evidence(f) {
  const trail=f.trail || [f.format,f.asset,f.rule];
  const context=f.context || [f.sources.join(', '),f.location || 'Asset',f.copies+' source record(s) · '+f.delta];
  return `<section class="pane">${line('<h2>Evidence path</h2>',btn('record',esc(f.ref || f.id)+icon('link',14),'eRef'))}
    ${f.conflicts?'<details class="variants" open><summary>Sources disagree · '+f.variants.length+' records</summary>'+
      f.variants.map(v=>'<div><strong>'+esc(v.source)+' · '+esc(v.level)+'</strong><p>'+
        esc([v.impact,v.expected&&'Expected '+v.expected,v.observed&&'Observed '+v.observed,v.fix,v.test].filter(Boolean).join('\n'))+'</p></div>').join('')+'</details>':''}
    <ol class="trail">${trail.map((v,i)=>`<li><span class="node">${icon(['box','server',f.kind||'file'][i])}</span><div><h4>${esc(v)}</h4><p>${esc(context[i])}</p></div></li>`).join('')}</ol>
    ${f.expected || f.observed?`<div class="compare"><div><span>Expected</span><strong>${esc(f.expected||'Unspecified')}</strong></div><div><span>Observed</span><strong class="hot">${esc(f.observed||'Unspecified')}</strong></div></div>`:''}
    ${btn('tab:Remediation','Review fix '+icon('next'),'primary wide')}</section>`;
}
function remediation(f) {
  return `<section class="pane"><h2>${esc(f.guard || 'Proposed fix')}</h2><p>${esc(f.fix||'The source includes no proposed fix. Record the next step in your review note.')}</p>
    ${f.test?'<p>'+esc(f.test)+'</p>':''}<h3>Assigned to</h3><p>${esc(f.owner||'Unassigned')}</p>
    ${f.note?'<h3>Review note</h3><p>'+esc(f.note)+'</p>':''}
    ${btn('triage','Edit decision '+icon('edit'),'primary wide')}</section>`;
}
function inspector() {
  const f=selected();
  const close=tool('hide','Close panel','close','hideInspector');
  if(ui.tab==='Chat' || ui.page==='Chat') return `<aside class="inspector chatPanel ${ui.drawer?'shown':''}">
    <div class="chatHead">${line('<h2>Chat</h2>',`<div class="row">${tool('page:Models','Model settings','sliders')}${ui.page==='Chat'?'':tool('tab:Evidence','Return to evidence','back')}${close}</div>`)}
    ${select('thread','Chat thread',currentTask()?[[currentTask().id,'Main Agent · '+currentTask().id],[currentTask().id+'/planner','Planner · '+currentTask().id]]:threadOptions(),ui.thread)}</div>${chatView()}</aside>`;
  if(!f) return `<aside class="inspector side"><h2>Review brief</h2><p>${esc(c.goal||'No goal specified.')}</p>
    <h3>Scope and constraints</h3><p>${esc(c.scope||'Not specified')}</p>
    ${btn('brief','Edit brief','secondary wide')}${btn('chat:main','Chat with Main Agent','primary wide')}</aside>`;
  return `<aside class="inspector ${ui.drawer?'shown':''}" aria-label="Selected finding">
    <div class="scroll"><div class="inspectHead">${line('<code>'+f.id+'</code>',`<div class="row">
      ${tool('triage','Edit decision','edit')}${tool('up','Previous finding','up')}${tool('down','Next finding','down')}${close}</div>`)}
    <h2 tabindex="-1">${esc(f.name)}</h2><div class="meta">${sev(f)}${state(f)}<code>${esc(f.asset)}</code></div>
    <p>${esc(f.impact||'No description supplied.')}</p></div>
    ${tabs('tab',[['Evidence','Evidence'],['Remediation','Remediation'],['Chat','Ask Studio']],ui.tab,'tabs')}
    ${ui.tab==='Remediation'?remediation(f):evidence(f)}</div>
    ${btn('chat:'+(currentTask()?.id||'main'),icon('ai',20)+'Ask about this finding'+icon('next',16),'ask')}</aside>`;
}
function chatView() {
  const role=ui.thread,model=providerFor(role);
  const local=model==='local';
  const chat=c.chats[role] || [];
  const f=selected();
  const task=c.tasks.find(t=>t.id===role.split('/')[0]);
  const prompts=(role==='planner'||role.endsWith('/planner'))?['Review plan','Scope']:['Status','Evidence','Fix'];
  const context=task?task.name+(task.ids.includes(f?.id)?' · '+f.id:''):f?f.id+' · '+f.name:c.name;
  return `<div class="chatRef">${esc(context)}</div><div class="messages" role="log">
    ${chat.length?chat.map((t,i)=>`<article class="${t.role}">${line('<b>'+esc(t.role==='user'?t.via==='Telegram'?'You · Telegram':t.via==='Briefing'?'Briefing':'You':threadLabel(role))+'</b>',stamp(t.time))}
    <p class="${t.error?'hot':''}">${chatText(t,task)}</p><small>${esc([t.finding,t.model||t.provider,t.usage?usageLabel(t.usage):''].filter(Boolean).join(' · '))}</small>${task&&currentTask()&&t.role==='assistant'&&!t.error?btn('rememberChat:'+i,'Save to memory','quiet'):''}</article>`).join(''):
    `<div class="introChat">${icon(role==='planner'?'list':'ai',28)}<h3>${esc(threadLabel(role))}</h3>
    <p>${local?'Local mode reads recorded data using commands. Connect a model for open questions.':'Ask a question about this review. The model receives the brief, relevant records, eligible memory and recent turns.'}</p>
    <div class="choices">${prompts.map(q=>btn('prompt:'+q,q,'subtle')).join('')}</div></div>`}
    ${busy.has(role)?'<p class="working">Waiting for the model…</p>':''}</div>
    <form id="messageForm" class="composer"><textarea aria-label="Message" maxlength="4096" name="question" required rows="2" placeholder="${local?'Status, evidence, fix, plan…':'Ask '+threadLabel(role)+'…'}">${esc(ui.drafts[role])}</textarea>
    ${line(btn('page:Models',icon('stack',15)+esc(local?'Local commands':config.models[model] || 'Model offline'),'quiet'),
    `<button type="submit" class="primary" aria-label="Send message" ${busy.has(role)?'disabled':''}>${icon('next')}</button>`)}</form>`;
}
function activity(events) {
  return events.map(e=>`<div class="event">${stamp(e.time)}<span><strong>${esc(e.agent)}</strong><span>${esc(e.message)}</span></span></div>`).join('');
}
function coverage() {
  const checks=[
    ['Evidence',f=>!!(f.observed||f.impact)],['Owner',f=>!!f.owner],
    ['Fix',f=>!!f.fix],['Decision',f=>f.state!=='In review']
  ];
  const rows=c.findings, page=rows.slice(ui.offset,ui.offset+50);
  const intro=head('Coverage','Completeness of the records in this review. Select a row to inspect missing details.',pager(rows.length,50));
  if(!rows.length) return intro+empty('Import a report to review evidence.');
  const summary=checks.map(([name,check])=>{
    const n=rows.filter(check).length;
    return `<div class="coverageStat"><span>${name}</span><progress max="${rows.length}" value="${n}" aria-label="${name}"></progress><code>${n} / ${rows.length}</code></div>`;
  }).join('');
  const matrix=page.map(f=>btn('focus:'+f.id,`<span><code>${f.id}</code> ${esc(f.name)}</span>`+
    checks.map(([name,fn])=>`<i class="${fn(f)?'':'hot'}" aria-label="${name} ${fn(f)?'present':'missing'}" title="${name} ${fn(f)?'present':'missing'}">${icon(fn(f)?'verified':'minus',16)}</i>`).join(''),'coverageRow')).join('');
  return intro+summary+'<div class="coverageRow labels"><span>Finding</span>'+checks.map(([name])=>'<span>'+name+'</span>').join('')+'</div>'+matrix;
}
function snapshotDetails(index) {
  const run=c.history[index];
  const result=index===0?c.findings:c.history[index-1].previous;
  const previous=new Map(run.previous.map(f=>[f.id,f]));
  const categories=['New','Changed','Reopened','Repeated','Retained'];
  const groups=categories.map(label=>{
    const items=result.filter(f=>f.delta===label);
    if(!items.length) return '';
    const list=items.map(f=>{
      const old=previous.get(f.id);
      const differences=old?['level','location','impact','expected','observed','fix'].filter(key=>old[key]!==f[key])
        .map(key=>`<p><b>${key}</b><br>${esc(old[key]||'—')} → ${esc(f[key]||'—')}</p>`).join(''):'';
      return `<div class="delta"><strong>${f.id} · ${esc(f.name)}</strong>${differences}</div>`;
    }).join('');
    return `<details ${label==='Changed'?'open':''}><summary>${label} (${items.length})</summary>${list}</details>`;
  }).join('');
  return `<p>${esc(new Date(run.time).toLocaleString())}</p>${run.sources.map(s=>`<p>${esc(s.file)} · ${esc(s.format)} · ${s.total} records · ${s.matched} matched expectations</p>`).join('')}
    ${groups}<h3>Absent from this snapshot</h3>${run.missing.map(item=>'<p>'+item.id+' · '+esc(item.name)+'</p>').join('')||'<p>None</p>'}
    <details><summary>Previous evidence (${run.previous.length})</summary><pre class="recordCode">${esc(JSON.stringify(run.previous,null,2))}</pre></details>`;
}
function agents() {
  const readers=ui.run?[...ui.run.busy].map(([key,v])=>`<div class="event">${icon('pulse')}<span><strong>${key}</strong><span>${esc(v)}</span></span></div>`).join(''):'';
  const start=btn('briefing',icon('play',15)+(briefing?'Working…':'Run briefing'),'primary',busy.size||briefing?'disabled':'');
  const replies=['main','planner'].map(role=>{
    const last=c.chats[role]?.findLast(t=>t.via==='Briefing' && t.role==='assistant');
    return last?row('chat:'+role,'chat',threadLabel(role),clipped(last.text,220),stamp(last.time)):'';
  }).join('');
  return head('Agents','Follow each handoff from source files to tasks.',ui.run?btn('cancel','Cancel import','secondary'):start)+
    runDirectory()+
    (ui.lastError?`<p role="alert" class="hot">${esc(ui.lastError)}</p>`:'')+
    (ui.run?`<p role="status">Reading ${ui.run.done} of ${ui.run.total} files</p><progress value="${ui.run.done}" max="${ui.run.total}"></progress>`:'')+
    ['main','planner',...[...busy].filter(t=>t.startsWith('T-'))].map(r=>row('chat:'+r,r==='main'?'ai':'list',threadLabel(r),
      r==='main'?'Merge evidence and summarize changes':r==='planner'?'Group open findings by asset':'Task conversation',
      busy.has(r)?'<span class="hot">Responding</span>':'<code>Ready</code>')).join('')+readers+
    (replies?'<h2 class="gapHead">Latest briefing</h2>'+replies:'')+
    '<h2 class="gapHead">Recent activity</h2>'+activity(c.events.slice(0,20));
}
function settings() {
  return head('Settings','This review is stored in this browser profile.')+
    '<p>Graph and task ordering adapted from BaaRai/ARTEX · GNU AGPL v3. <a class="textLink" download="Shokunin-Studio-source.zip" href="data:application/zip;base64,STUDIO_SOURCE_HERE">Download source and licenses</a></p>'+
    row('brief','edit',c.name,c.goal || 'Edit goal and scope')+row('switch','cube','Reviews',projects.length+' on this device')+
    row('theme','sun','Appearance',document.documentElement.dataset.theme==='dark'?'Dark':'Light')+
    row('page:Notifications','bell','Notifications',c.alerts.join(', ')||'Off')+
    row('page:Models','stack','Models',config.token?'Local service connected':'Offline mode')+
    `<h2 class="gapHead">Data</h2><p>${esc(storageIssue || (demoOnly?'Temporary preview. Changes disappear on reload.':'Stored in IndexedDB. Export before clearing browser data or switching between the HTML file and the local service.'))}</p>`+
    btn('page:Reports','Open reports '+icon('next'),'openLink')+
    (!demoOnly && !c.sample?btn('remove','Delete this review','quiet hot'):'');
}
function notifications() {
  return head('Notifications','Choose where to send counts and highest severity. Alerts omit report text, names and URLs.')+
    (c.sample?'<p>Alerts are disabled for the example. Create a review to configure delivery.</p>':'')+
    ['Slack','Discord','Telegram'].map(name=>{
      const ready=config.channels.includes(name);
      return `<div class="settingsRow"><label><input type="checkbox" name="channel" value="${name}" ${ready&&!c.sample?'':'disabled'} ${c.alerts.includes(name)?'checked':''}> ${name}</label>
      ${ready?btn('test:'+name,'Send test','subtle'):'<code>Not configured</code>'}</div>`;
    }).join('')+
    `<div class="settingsRow">Minimum severity${select('threshold','Minimum severity',engine.levels.slice(0,-1),c.threshold)}</div>
    <div class="settingsRow"><label><input type="checkbox" name="errors" ${c.errors?'checked':''}> Notify on import failure</label></div>
    <h2 class="gapHead">Telegram chat</h2><p>Link this tab to the configured Telegram chat and user. Messages can include task names, evidence and model replies. Leave Studio open while chatting.</p>
    <pre class="recordCode">/status   /tasks
/main Summarize the review
/planner What should we review first?
/task T-1 Show evidence</pre>
    ${config.bot?btn('bot',bot?'Disconnect · '+bot.state:'Link this review','secondary'):'<p>Set a bot token, chat ID and user ID to connect.</p>'}
    <h2 class="gapHead">Setup</h2><p>Set the service variables in the local launch environment. Restart Studio after changing them.</p>
    <pre class="recordCode">STUDIO_SLACK_WEBHOOK
STUDIO_DISCORD_WEBHOOK
STUDIO_TELEGRAM_TOKEN
STUDIO_TELEGRAM_CHAT_ID
STUDIO_TELEGRAM_USER_ID</pre>`;
}
function pageView(rows) {
  switch(ui.page) {
    case 'Memory':return memoryView();
    case 'Coverage':return coverage();
    case 'Findings':return findingTable(rows,false);
    case 'Assets':return head('Assets','Open an asset to see its findings and review coverage.')+
      (assetGroups(c.findings).map(([asset,items])=>row('asset:'+items[0].id,'cube',asset,
        `${items.filter(engine.active).length} open · ${items.filter(f=>f.fix).length} with a proposed fix · ${items.filter(f=>f.owner).length} assigned`,sev(items[0]))).join('')||empty('Import a report to see assets.'));
    case 'Tasks':return taskIndex();
    case 'Agents':return agents();
    case 'Activity log':return head('Activity log','Events in this review, newest first.')+activity(c.events);
    case 'Chat':return head('Conversations','Choose the Main Agent, Planner or a specific task.')+threadOptions().map(([id,label])=>
      row('chat:'+id,'chat',label,clipped(c.chats[id]?.at(-1)?.text || 'Start a conversation',110),busy.has(id)?'<span class="hot">Waiting</span>':'',ui.thread===id)).join('');
    case 'Notebook':return head('Notebook','Private notes stay out of chat and Markdown exports.',btn('note',icon('plus')+'New note','secondary'))+
      (c.notes.map((note,i)=>row('note:'+i,'notes',clipped(note.text,160),new Date(note.time).toLocaleString())).join('')||empty('No notes yet.'));
    case 'History':return head('Review history','Each import preserves the previous findings. Absence alone does not confirm a fix.',loadButton())+
      (c.history.map((run,i)=>row('snapshot:'+i,'clock',new Date(run.time).toLocaleString(),
        `${run.append?'Added':'Snapshot'} · ${run.sources.length} sources · ${run.missing.length} absent`)).join('')||empty('Your first import will appear here.'));
    case 'Reports':return head('Reports','Markdown includes review decisions and finding notes. JSON exports the current findings for reimport.')+
      `<div class="actions2">${btn('download:md',icon('export')+'Markdown','primary')}${btn('download:json',icon('export')+'JSON','secondary')}</div>
      ${demoOnly?'':'<div class="backupRow"><h2>Project backup</h2><p>Includes private notes, chats, decisions and history in plain text. Restore opens a separate copy with integrations off.</p><div class="actions2">'+
        btn('backup',icon('archive')+'Save backup','secondary')+btn('restore',icon('import')+'Restore backup','secondary')+'</div></div>'}
      <pre class="recordCode">${esc(report())}</pre>`;
    case 'Models':return modelsView();
    case 'Notifications':return notifications();
    case 'Settings':return settings();
  }
}
function render(scrollEnd=false) {
  const first=$('#firstTask');
  if(first?.elements&&first.dataset.project===c.key)ui.firstForm=first;
  const focus=document.activeElement,wasText=focus?.name==='question',caret=focus?.selectionStart;
  const railScroll=$('.sessionRail')?.scrollTop||0,jobScroll=$('.jobBody')?.scrollTop||0;
  const scroll=$('.messages')?.scrollTop, savedPage=$('.page')?.scrollTop || 0;
  const small=matchMedia('(max-width:930px)').matches;
  const slim=(!small && matchMedia('(max-width:1220px)').matches)?!ui.menu:ui.slim;
  document.body.className=(currentTask()&&ui.section==='Graph'&&ui.graphWide?'graphWide ':'')+(slim?'slim ':'')+(ui.menu?'menuOpen ':'')+(ui.drawer?'drawerOpen':'');
  $('#head').innerHTML=header();
  $('#rail').innerHTML=rail();
  const rows=['Overview','Findings'].includes(ui.page)?filtered():[];
  const task=currentTask(), graph=$('.graphScroll');
  const graphX=graph?.scrollLeft||0, graphY=graph?.scrollTop||0;
  const content=task?taskDetails(task):ui.page==='Overview'?overview(rows):`<section class="page">${pageView(rows)}</section>`;
  const full=ui.expanded||['Models','Memory'].includes(ui.page)&&ui.tab!=='Chat'||ui.page==='Tasks'&&(!task||ui.section==='Sessions'||!ui.drawer&&ui.section!=='Findings');
  const preserveForm=ui.firstForm&&ui.page==='Tasks'&&!task&&!c.tasks.length&&!c.sample&&ui.firstForm.dataset.project===c.key;
  $('#main').innerHTML=`<div class="workspace ${full?'expanded':''}">${content}${full?'':inspector()}</div>`;
  if(preserveForm&&$('#firstTask'))$('#firstTask').replaceWith(ui.firstForm);
  if(task)ui.firstForm=null;
  if($('#firstTask')?.elements)$('#firstTask').dataset.project=c.key;
  if($('.page')) $('.page').scrollTop=savedPage;
  const viewport=$('.graphScroll');
  if(task&&ui.section==='Graph') bindMap();
  if(viewport&&graph) {viewport.scrollLeft=graphX;viewport.scrollTop=graphY;}
  if($('.sessionRail'))$('.sessionRail').scrollTop=railScroll;
  if($('.jobBody'))$('.jobBody').scrollTop=scrollEnd?0:jobScroll;
  if($('.messages')) $('.messages').scrollTop=scrollEnd || scroll===undefined?$('.messages').scrollHeight:scroll;
  if(wasText && $('.composer textarea')) {
    const input=$('.composer textarea'); input.focus({preventScroll:true}); input.setSelectionRange(caret,caret);
  }
  const canvas=$('.map canvas, .start canvas');
  if(canvas) terrainImage(canvas,rows.slice(ui.offset,ui.offset+5).findIndex(f=>f.id===ui.selected),document.documentElement.dataset.theme==='light');
}
