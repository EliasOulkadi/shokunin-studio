'use strict';
const nodeTones={Task:'#999fab',Goal:'#20b598',Worker:'#629ff5',Record:'#ff7858',Source:'#d9a64a',Group:'#a893f8',Summary:'#bf83f0',Asset:'#36acbf'};
function journeyData(task){
  const nodes=[],edges=[],run=latestRun(task),items=taskItems(task);
  const add=(id,type,title,sub,action,state='')=>nodes.push({id,type,title,sub,action,state});
  const edge=(src,dst,rel='links')=>edges.push({src,dst,rel});
  add('task','Task',task.name,task.id+' · '+task.state,'taskSection:Overview');
  const reviews=run?.jobs.filter(j=>j.kind==='reviewer')||[];
  const goals=reviews.length?reviews.map(j=>j.title):goalList(task);
  const records=new Map(),assets=new Map(),included=new Set();
  const actual=new Map(items.map(f=>[f.id,f]));
  const folded=ui.fold||(!run&&items.length>220);
  function linkRecord(parent,f){
    edge(parent,f.id,'references');
    if(included.has(f.id))return;
    included.add(f.id);
    const current=actual.get(f.id);
    add(f.id,'Record',f.name,f.id+' · '+f.level,current?'graphTasks:'+f.id:'taskSection:Activity');
    if(current){
      add('s'+f.id,'Source',current.sources.join(', '),'Current · '+current.state,'graphRecord:'+f.id);
      edge(f.id,'s'+f.id);
    }
    const group=records.get(f.asset)||[];
    group.push(f.id);records.set(f.asset,group);
  }
  goals.forEach((g,i)=>{
    const goal='g'+i,job=reviews[i],index=goalList(task).indexOf(g);
    add(goal,'Goal',g,task.accepted?.includes(g)?'Accepted':index<0?'Prior brief':'Open',index<0?'jobNode:'+i:'goalNode:'+index);
    edge('task',goal);
    if(job){
      const worker='w'+i;
      add(worker,'Worker',job.slot?'Reviewer '+job.slot:job.state,job.state+(job.usage?' · '+job.usage.output+' out':''),'jobNode:'+i);
      edge(goal,worker,'assigned');
      job.context.findings.forEach(f=>linkRecord(worker,f));
    }
  });
  const summary=run?.jobs.findIndex(j=>j.kind==='main')??-1;
  if(summary>=0){
    add('summary','Summary','Main Agent',run.jobs[summary].state,'jobNode:'+summary);
    reviews.forEach((j,i)=>{if(['Complete','Reused'].includes(j.state))edge('w'+i,'summary','yields');});
  }
  if(!run){
    for(const f of items){
      if(!assets.has(f.asset)){
        const key='a'+assets.size;
        assets.set(f.asset,key);
        add(key,'Asset',f.asset,'Linked evidence','taskAsset:'+f.id);
        edge('task',key);
      }
      linkRecord(assets.get(f.asset),f);
    }
  }
  if(folded)for(const [asset,ids] of records){
    const id='d'+ids[0];
    add(id,'digest',asset,ids.length+' records',items.length>220&&!run?'taskAsset:'+ids[0]:'fold','active');
    for(const key of ids){edge(id,key,'covers');edge(id,'s'+key,'covers');}
  }
  const {viewNodes,viewEdges}=collapseDigestGraph(nodes,edges);
  return {nodes:viewNodes,edges:viewEdges,folded,run};
}
function journeySVG(data,exporting=false){
  const {nodes,edges}=data,positions=computeLayout(nodes,edges,110,276);
  const light=document.documentElement.dataset.theme==='light';
  const fg=light?'#24221f':'#faf8f4',bg=light?'#fcfbf7':'#0e0e10',panel=light?'#fff':'#19191c';
  const dim=light?'#535351':'#b0b0b8',border=light?'#d2d2cc':'#39393e';
  const width=Math.max(...[...positions.values()].map(p=>p.x))+290;
  const height=Math.max(...[...positions.values()].map(p=>p.y))+154;
  const links=edges.map(e=>{
    const a=positions.get(e.src),b=positions.get(e.dst),x=a.x+245,y=a.y+77,X=b.x+45,Y=b.y+77;
    const tone=e.rel==='references'?nodeTones.Record:e.rel==='assigned'?nodeTones.Worker:e.rel==='yields'?nodeTones.Summary:dim;
    return '<path d="M'+x+' '+y+' C'+(x+45)+' '+y+' '+(X-45)+' '+Y+' '+X+' '+Y+'" fill="none" stroke="'+tone+'" stroke-opacity=".62" stroke-width="1.6"/><circle cx="'+X+'" cy="'+Y+'" r="3" fill="'+tone+'"/>';
  }).join('');
  let mini='';
  const cards=nodes.map((n,index)=>{
    const type=n.type==='digest'?'Group':n.type,tone=nodeTones[type],p=positions.get(n.id);
    mini+='<rect x="'+(p.x+45)+'" y="'+(p.y+39)+'" width="200" height="76" rx="8" fill="'+tone+'"/>';
    const attrs=exporting?'':'data-action="'+esc('inspectNode:'+index)+'" role="button" tabindex="0" aria-label="'+esc(type+' '+n.title)+'"';
    return '<g class="graphNode" transform="translate('+(p.x+45)+' '+(p.y+39)+')" '+attrs+'><title>'+esc(n.title+' · '+n.sub)+'</title>'+
      '<rect width="200" height="76" rx="10" fill="'+panel+'" stroke="'+border+'"/><rect x="14" y="12" width="8" height="8" rx="2" fill="'+tone+'"/>'+
      '<text font-size="10" x="28" y="20" fill="'+dim+'" letter-spacing="1.4">'+type.toUpperCase()+'</text>'+
      '<text x="14" y="42" font-size="14" font-weight="550" fill="'+fg+'">'+esc(clipped(n.title,21))+'</text>'+
      '<text x="14" y="62" font-size="11.5" fill="'+dim+'">'+esc(clipped(n.sub,26))+'</text></g>';
  }).join('');
  const box='0 0 '+width+' '+height;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" class="journeySVG" viewBox="'+box+'" data-w="'+width+'" data-h="'+height+'" aria-label="Explore Graph" font-family="Geist,Arial,sans-serif">'+
    '<defs><pattern id="journeyDots" width="19" height="19" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="0.9" fill="'+border+'"/></pattern></defs>'+
    '<rect width="100%" height="100%" fill="'+bg+'"/><rect width="100%" height="100%" fill="url(#journeyDots)"/>'+links+cards+'</svg>';
  return {svg:svg.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,''),
    mini:'<svg class="miniMap" aria-label="Recenter graph" viewBox="'+box+'">'+mini+'<rect class="lens" fill="none" stroke="currentColor" stroke-width="2%" /></svg>'};
}
function journeyView(){
  const data=journeyData(currentTask()),{svg,mini}=journeySVG(data);
  const types=new Set(data.nodes.map(n=>n.type==='digest'?'Group':n.type));
  const legend=[...types].map(type=>'<span><i style="background:'+nodeTones[type]+'"></i>'+type+'</span>').join('');
  return '<div class="journey"><div class="graphBar">'+mapTabs()+'<div class="row">'+
    (types.has('Record')||types.has('Group')?btn('fold',data.folded?'Expand records':'Group by asset','subtle',!data.run&&taskItems(currentTask()).length>220?'disabled':''):'')+
    tool('graphExport','Export graph','export')+tool('expand',ui.graphWide?'Exit full width':'Full width',ui.graphWide?'unfit':'fit')+'</div></div>'+
    '<div class="scene" tabindex="0" aria-label="Drag to pan. Use plus and minus to zoom.">'+svg+
    '<div class="clusterLegend">'+legend+'</div><div class="zoomStack">'+tool('mapZoom:in','Zoom in','plus')+tool('mapZoom:out','Zoom out','minus')+tool('mapZoom:fit','Fit graph','fit')+'</div>'+mini+'</div>'+
    line('<code>'+data.nodes.length+' nodes · '+data.edges.length+' links</code>','<code>'+esc(data.run?new Date(data.run.start).toLocaleString()+' · '+data.run.state:'Current brief')+'</code>')+'</div>';
}
const mapTabs=()=>tabs('journey',[['journey','Task graph'],['evidence','Evidence paths']],ui.mapMode,'segments');
function bindMap(){
  const svg=$('.journeySVG'),mini=$('.miniMap');
  if(!svg?.getScreenCTM)return;
  const w=Number(svg.dataset.w),h=Number(svg.dataset.h);
  ui.camera??={x:w/2,y:h/2,k:1};
  const camera=ui.camera;
  const point=(el,e)=>new DOMPoint(e.clientX,e.clientY).matrixTransform(el.getScreenCTM().inverse());
  const paint=()=>{
    camera.x=Math.max(0,Math.min(w,camera.x));camera.y=Math.max(0,Math.min(h,camera.y));
    const W=w/camera.k,H=h/camera.k;
    const rect=[camera.x-W/2,camera.y-H/2,W,H];
    svg.setAttribute('viewBox',rect.join(' '));
    ['x','y','width','height'].forEach((a,i)=>mini.querySelector('.lens').setAttribute(a,rect[i]));
  };
  const zoom=(factor,at=camera)=>{
    const prev=camera.k;
    camera.k=Math.max(.5,Math.min(150,prev*factor));
    camera.x=at.x+(camera.x-at.x)*prev/camera.k;
    camera.y=at.y+(camera.y-at.y)*prev/camera.k;
    paint();
  };
  svg.adjust=arg=>{if(arg==='fit'){Object.assign(camera,{x:w/2,y:h/2,k:1});paint();}else zoom(arg==='in'?1.35:1/1.35);};
  svg.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(-Math.sign(e.deltaY)*.18),point(svg,e));},{passive:false});
  let origin;
  svg.onpointerdown=e=>{
    if(e.target.closest('.graphNode'))return;
    svg.setPointerCapture(e.pointerId);origin=point(svg,e);
  };
  svg.onpointermove=e=>{if(!origin)return;const p=point(svg,e);camera.x+=origin.x-p.x;camera.y+=origin.y-p.y;paint();};
  svg.onlostpointercapture=()=>{origin=null;};
  mini.onclick=e=>{const p=point(mini,e);camera.x=p.x;camera.y=p.y;paint();};
  $('.scene').onkeydown=e=>{
    if(['+','=','-','0'].includes(e.key))return svg.adjust(e.key==='0'?'fit':e.key==='-'?'out':'in');
    const move={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(move){e.preventDefault();camera.x+=move[0]*w/camera.k/8;camera.y+=move[1]*h/camera.k/8;paint();}
  };
  paint();
}
function mapZoom(arg){$('.journeySVG')?.adjust?.(arg);}
function inspectNode(index){
  const task=currentTask(),{nodes,edges}=journeyData(task),n=nodes[index];
  if(!n)return;
  const links=edges.filter(e=>e.src===n.id||e.dst===n.id).map(e=>{
    const j=nodes.findIndex(v=>v.id===(e.src===n.id?e.dst:e.src)),other=nodes[j];
    return row('inspectNode:'+j,e.src===n.id?'next':'back',other.title,other.sub);
  }).join('');
  const job=n.action.startsWith('jobNode:')?latestRun(task)?.jobs[Number(n.action.split(':')[1])]:null;
  modal(n.type==='digest'?'Group':n.type,'<h3>'+esc(n.title)+'</h3><p>'+esc(n.sub)+'</p>'+
    (job?'<p class="taskMemo">'+esc(clipped(job.answer,420))+'</p>':'')+
    btn(n.action,'Open '+(job?'session':n.type==='digest'?'records':n.type.toLowerCase())+icon('next'),'secondary')+
    '<h3 class="gapHead">Connections</h3>'+links);
}
