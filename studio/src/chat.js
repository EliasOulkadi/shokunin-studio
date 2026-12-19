'use strict';
const busy = new Set();
let bot=null;
function threadLabel(role) {
  if(role.includes('/main-'))return role.split('/')[0]+' · Session #'+(Number(role.split('-').at(-1))+1);
  if(role.endsWith('/planner')) return role.split('/')[0]+' · Planner';
  return role==='main'?'Main Agent':role==='planner'?'Planner':role;
}
function providerFor(role) {
  if(role.endsWith('/planner')) return c.models.planner||'local';
  return c.models[role] || (role.startsWith('T-') && c.models.tasks) || 'local';
}
function threadOptions() {
  return [['main','Main Agent'],['planner','Planner'],...c.tasks.flatMap(t=>[...mainThreads(t).map((id,i)=>[id,id+' · '+t.name]),[t.id+'/planner',t.id+' · Planner · '+t.name]])];
}
async function ask(role,question,via='Studio') {
  if(busy.has(role)) return 'This thread is busy. Please try again.';
  if(!question.trim()) return 'Enter a question.';
  if(!threadOptions().some(([id])=>id===role)) return 'Unknown task. Use /tasks.';
  const chats=c.chats[role] ||= [];
  const provider=providerFor(role);
  const local=provider==='local';
  const previous=chats.filter(t=>!t.error && t.provider===provider && (!t.profile||t.profile===config.models[provider]));
  const history=previous.slice(-8)
    .map(t=>({role:t.role,content:t.text.slice(0,3000)}));
  const finding=via==='Studio' && (!role.startsWith('T-') ||currentTask()?.id===role.split('/')[0]) ? ui.selected : null;
  busy.add(role);
  chats.push({time:now(),role:'user',text:question,via,provider,finding,profile:config.models[provider]});
  log(role.includes('/main-')?role.split('/')[0]:threadLabel(role),via+' · '+(local?'Reading project records':'Waiting for '+provider));
  save(); render(true);
  let reply,usage,model,failed=false;
  try {
    if(local) reply=engine.answer(c,role,question,finding);
    else {
      if(!Object.hasOwn(config.models,provider)) throw Error('This model is offline. Check Models or switch to Local.');
      const context=engine.context(c,role,finding,question);
      const task=c.tasks.find(t=>t.id===role.split('/')[0]);
      context.memory=recall(task,question,previous.slice(0,-8));
      const result=await api('chat',{provider,profile:config.models[provider],role:role.endsWith('/planner')?'planner':role.split('/')[0],question,history,context});
      usage=result.usage;model=result.model;
      if(result.truncated) result.answer+='\n[Output limit reached]';
      const ids=new Set(context.findings.map(f=>f.id));
      const unknown=[...new Set(result.answer.toUpperCase().match(/\bSEC-\d+\b/g)||[])].filter(id=>!ids.has(id));
      reply=unknown.length?'Check references outside the supplied records ('+unknown.join(', ')+').\n\n'+result.answer:result.answer;
    }
  } catch(e) { reply=e.message; failed=true; }
  finally { busy.delete(role); }
  chats.push({time:now(),role:'assistant',text:reply,error:failed,via,provider,usage,model,profile:config.models[provider]});
  log(role.includes('/main-')?role.split('/')[0]:threadLabel(role),failed?'Reply failed. Check chat.':'Replied via '+via+' · '+provider);
  save(); render(true);
  return reply;
}
async function telegramCommand(text) {
  const match=text.match(/^\/(\w+)(?:@\w+)?(?:\s+([\s\S]*))?$/);
  const command=match?match[1].toLowerCase():bot?.thread || 'main';
  const args=match?(match[2]||''):text;
  if(command==='tasks') return c.tasks.map(t=>`${t.id} · ${t.state} · ${t.name}`).join('\n') || 'No tasks.';
  if(command==='status') return `${c.name} · ${c.findings.filter(engine.active).length} open · ${c.tasks.filter(t=>t.state!=='Done').length} tasks · ${ui.run?'Reading files':'Idle'}`;
  if(command==='task') {
    const [,id,question]=args.match(/^(T-\d+)(?:\s+([\s\S]*))?$/i)||[];
    const task=c.tasks.find(t=>t.id===id?.toUpperCase());
    if(!task) return 'Use /tasks and then /task T-1 [question]';
    if(!question && bot) {
      bot.thread=task.id;
      return task.id+' · '+task.name+' · '+task.state+'\nSend a question here or use /main to switch.';
    }
    return ask(id.toUpperCase(),question || 'status','Telegram');
  }
  if(!match && command.startsWith('T-')) return ask(command,args,'Telegram');
  if(command==='main' || command==='planner') {
    if(bot && !args) {
      bot.thread=command;
      return 'Selected '+threadLabel(command);
    }
    return ask(command,args || 'status','Telegram');
  }
  return '/status · /tasks · /main question · /planner question · /task T-1 question';
}
async function toggleBot() {
  if(bot) {
    const old=bot;
    bot=null; clearTimeout(old.timer);
    log('Telegram','Chat disconnected.'); save(); render();
    try { await api('telegram',{session:old.session,disconnect:true}); }
    catch { notice('Disconnected here. Server session expires automatically.'); }
    return;
  }
  if(!config.bot || demoOnly) return;
  const link={session:uid(),state:'Connecting',queue:Promise.resolve()};
  bot=link;
  render();
  async function poll() {
    try {
      const {messages}=await api('telegram',{session:link.session});
      if(bot!==link) return;
      if(link.state!=='Connected') {
        link.state='Connected'; log('Telegram','Chat linked to '+c.name); save(); render();
      }
      for(const m of messages) {
        link.queue=link.queue.then(async()=>{
          if(bot!==link) return;
          const text=(await telegramCommand(m.text)).slice(0,3700);
          if(bot===link) await api('reply',{ticket:m.ticket,session:link.session,text});
        }).catch(()=>{if(bot===link) {log('Telegram','Reply could not be delivered.'); save(); render();}});
      }
    } catch(e) {
      if(bot!==link) return;
      bot=null;
      log('Telegram','Chat stopped. '+e.message); save(); render(); notice(e.message); return;
    }
    if(bot===link) link.timer=setTimeout(poll,4000);
  }
  void poll();
}

// A briefing starts two independent reviews of the same snapshot. No output is executed.
let briefing=false;
async function runBriefing() {
  if(briefing || ui.run || busy.size) return;
  briefing=true;
  const prompts=[
    ['main','Summarize the current review against its goal. Cite finding IDs, distinguish observations from assumptions and call out missing evidence.'],
    ['planner','Propose a prioritized remediation plan for this review. Reference task and finding IDs. For each priority give one acceptance criterion.']
  ];
  log('Studio','Briefing started.');
  render();
  try {
    await Promise.all(prompts.map(([role,q])=>ask(role,providerFor(role)==='local'?(role==='main'?'status':'plan'):q,'Briefing')));
    const errors=prompts.filter(([role])=>c.chats[role]?.at(-1)?.error);
    log('Studio',errors.length?'Briefing ended with errors. Check the affected thread.':'Briefing ready in Main Agent and Planner.');
    notice(errors.length?'Check the agent replies.':'Briefing ready.');
  } finally { briefing=false;save();render(); }
}
function chatText(turn,task) {
  const clean=esc(turn.text);
  if(turn.role!=='assistant' || turn.error) return clean;
  return clean.replace(/\b(SEC-\d+|T-\d+)\b/g,id=>{
    if(id.startsWith('T-')) return c.tasks.some(t=>t.id===id)?btn('task:'+id,id,'textLink'):id;
    if(task&&!task.ids.includes(id))return id;
    return c.findings.some(f=>f.id===id)?btn('ref:'+id,id,'textLink'):id;
  });
}
