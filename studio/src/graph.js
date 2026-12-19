'use strict';
// A single renderer for the live workspace, portable SVG exports and the example.
const graphSize=20;
function graphLayout(project,rows,{selected,task,light=false,exporting=false,start=0,total=rows.length}={}) {
  const bg=light?'#faf9f5':'#0a0a0b',ink=light?'#191915':'#f3f1ec',dim=light?'#62625d':'#aaa9a5';
  const border=light?'#bdbcb5':'#3e3d3b',panel=light?'#ffffff':'#161617';
  const accent=light?'#b63c18':'#ff774f',wash=light?'#ffede5':'#281b16';
  const groups=new Map();
  for(const f of rows) {
    if(!groups.has(f.asset)) groups.set(f.asset,[]);
    groups.get(f.asset).push(f);
  }
  const W=1020,H=Math.max(326,rows.length*94+120),center=(H+32)/2;
  const text=(x,y,line,size=14,color=ink,weight=500,anchor='start',mono=false)=>
    `<text x="${x}" y="${y}" fill="${color}" font-family="${mono?'Geist Mono,monospace':'Geist,Arial,sans-serif'}" font-size="${size}" text-anchor="${anchor}" font-weight="${weight}">${esc(line)}</text>`;
  const glyph=(x,y,id,color=ink,size=20)=>`<path transform="translate(${x-size/2} ${y-size/2}) scale(${size/24})" d="${symbols[id]}" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`;
  const nodes=[],links=[];
  function node(action,label,body,hot=false) {
    const attrs=exporting?'':`role="button" tabindex="0" aria-label="${esc(label)}" data-action="${esc(action)}"`;
    nodes.push(`<g ${attrs} class="graphNode${hot?' on':''}"><title>${esc(label)}</title>${body}</g>`);
  }
  function link(x,y,x2,y2,hot) {
    const color=hot?accent:border,dx=(x2-x)*.58;
    const d=`M${x} ${y}C${x+dx} ${y} ${x2-dx} ${y2} ${x2} ${y2}`;
    const path=`<path d="${d}" stroke="${color}" fill="none" stroke-width="${hot?2.3:1.55}"/><circle cx="${x2-4}" cy="${y2}" r="3" fill="${color}"/>`;
    if(hot) links.push(path); else links.unshift(path);
  }
  const root=task||project;
  node(task?'taskSection:Findings':'brief',root.name,
    `<circle cx="96" cy="${center}" r="48" stroke="${border}" stroke-dasharray="2 5" fill="${bg}"/>
     <circle cx="96" cy="${center}" r="34" stroke="${accent}" fill="${wash}"/>`+
    glyph(96,center,task?'list':'stack',accent,32)+text(96,center+73,clipped(root.name,19),15,ink,600,'middle')+
    text(96,center+93,task?task.id:project.sample?'EXAMPLE':'REVIEW',11,dim,450,'middle',true));
  const vertices=[{id:'root'}],edges=[];
  for(const [asset,items] of groups) {
    const aid='asset:'+items[0].id;
    vertices.push({id:aid});edges.push({src:'root',dst:aid});
    for(const f of items) {
      vertices.push({id:f.id},{id:'record:'+f.id});
      edges.push({src:aid,dst:f.id},{src:f.id,dst:'record:'+f.id});
    }
  }
  const pos=computeLayout(vertices,edges);
  const height=id=>center+pos.get(id).y-pos.get('root').y;
  for(const [asset,items] of groups) {
    const y=height('asset:'+items[0].id);
    const hot=items.some(f=>f.id===selected),tone=hot?accent:border;
    link(130,center,261,y,hot);
    node('graphAsset:'+items[0].id,asset,`<rect x="261" y="${y-22}" width="44" height="44" rx="12" fill="${hot?wash:panel}" stroke="${tone}"/>`+
      glyph(283,y,'cube',hot?accent:ink,22)+text(283,y+43,clipped(asset,20),14,hot?accent:ink,520,'middle'),hot);
    for(const f of items) {
      const fy=height(f.id),on=f.id===selected;
      const color=on?accent:border,level=['High','Critical'].includes(f.level)?accent:dim;
      link(305,y,425,fy,on);
      link(731,fy,821,fy,on);
      node('select:'+f.id,f.id+' · '+f.name,
        `<rect x="425" y="${fy-32}" width="306" height="64" rx="9" stroke="${color}" stroke-width="${on?1.6:1}" fill="${on?wash:panel}"/>`+
        glyph(447,fy-11,'finding',level,15)+text(462,fy-7,f.id,12,on?accent:dim,500,'start',true)+
        text(715,fy-7,f.level,12,level,550,'end')+text(441,fy+17,clipped(f.name,32),15,ink,550),on);
      const ref=f.ref||f.sources[0];
      node('graphRecord:'+f.id,'Evidence · '+f.sources.join(', '),`<circle cx="841" cy="${fy}" r="20" fill="${on?wash:panel}" stroke="${color}"/>`+
        glyph(841,fy,'file',on?accent:dim,18)+text(874,fy-3,clipped(ref,15),13,ink,550)+
        text(874,fy+15,f.conflicts?'Check sources':f.copies>1?f.copies+' records':f.state,12,f.conflicts?accent:dim),on);
      node('graphTasks:'+f.id,'Open '+f.id+' in findings',
        `<rect x="550" y="${fy-26}" width="77" height="22" rx="5" stroke="${border}" fill="${bg}"/>`+
        text(589,fy-11,'Details',11,dim,480,'middle',true));
    }
  }
  const captions=[[96,task?'TASK':'REVIEW'],[283,'ASSETS'],[578,'FINDINGS'],[901,'EVIDENCE']];
  return `<svg xmlns="http://www.w3.org/2000/svg" class="exploration" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="Explore Graph">
    <defs><pattern id="gridDots" width="21" height="21" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".9" fill="${border}" opacity=".66"/></pattern></defs>
    <rect width="100%" height="100%" fill="${bg}"/><rect width="100%" height="100%" fill="url(#gridDots)"/>
    ${captions.map(([x,label])=>text(x,36,label,12,dim,480,'middle',true)).join('')}
    ${links.join('')}${nodes.join('')}
    ${text(26,H-18,'SHOKUNIN   /   EXPLORE GRAPH',11,dim,450,'start',true)}
    ${text(994,H-18,(start+1)+'–'+(start+rows.length)+'  /  '+total,11,dim,450,'end',true)}
    </svg>`.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,'');
}
function graphData(exporting=false) {
  const task=currentTask(),all=task?taskItems(task):[];
  const active=all.find(f=>f.id===ui.selected)||all[0];
  const focus=ui.branch && active;
  const rows=focus?all.filter(f=>f.asset===active.asset):all;
  const start=Math.floor(Math.max(0,rows.indexOf(active))/graphSize)*graphSize;
  const nodes=rows.slice(start,start+graphSize);
  return {active,rows,start,svg:nodes.length?graphLayout(c,nodes,{selected:active.id,task,
    light:document.documentElement.dataset.theme==='light',exporting,start,total:rows.length}):''};
}
function graphView() {
  if(ui.mapMode==='journey')return journeyView();
  const {active,rows,start,svg}=graphData(),task=currentTask();
  const controls=`<div class="row">${active?tool('graphExport','Save visible graph as SVG','export')+tool('expand',ui.graphWide?'Exit full width':'Full width',ui.graphWide?'unfit':'fit'):''}</div>`;
  const top=line(mapTabs(),controls);
  if(!active) return top+empty('Add evidence to this task to build its graph. '+btn('taskSection:Overview','Open overview','textLink'));
  return `<div class="graphBox">${top}
    <div class="graphBar">${tabs('branch',[['all','All assets'],['one','Focus asset']],ui.branch?'one':'all','segments')}
    <div class="row">${tool('zoom:out','Zoom out','minus')}${btn('zoom:fit',ui.zoom?ui.zoom+'%':'Fit','quiet')}${tool('zoom:in','Zoom in','plus')}</div></div>
    <div class="graphScroll" tabindex="0" aria-label="Scrollable graph"><div style="width:${ui.zoom||100}%;min-width:${ui.zoom?ui.zoom*7.3:0}px">${svg}</div></div>
    <div class="graphBar"><div class="row">${tool('graphStep:prev','Previous finding','back')}<code>${rows.indexOf(active)+1} / ${rows.length}</code>${tool('graphStep:next','Next finding','next')}</div>
    ${rows.length>graphSize?`<div class="row">${tool('graphPage:prev','Previous group','up')}<code>${1+start/graphSize} / ${Math.ceil(rows.length/graphSize)}</code>${tool('graphPage:next','Next group','down')}</div>`:''}
    ${btn('select:'+active.id,active.id+icon('next'),'subtle')}</div></div>`;
}
function graphMove(key,arg) {
  const {rows,active,start}=graphData(),dir=arg==='next'?1:-1;
  const n=key==='graphStep'?(rows.indexOf(active)+dir+rows.length)%rows.length:
    ((start/graphSize+dir+Math.ceil(rows.length/graphSize))%Math.ceil(rows.length/graphSize))*graphSize;
  ui.selected=rows[n]?.id;ui.tab='Evidence';render();
  $('.graphNode.on[data-action^="select:"]')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
}
function graphDownload() {
  const {svg}=ui.mapMode==='journey'?journeySVG(journeyData(currentTask()),true):graphData(true);
  if(!svg) return;
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
  link.download='Shokunin-'+(currentTask()?.id||'review')+'-graph.svg';
  link.click(); setTimeout(()=>URL.revokeObjectURL(link.href),3000);
}
