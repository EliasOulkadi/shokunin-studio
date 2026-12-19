'use strict';
// URLs and credentials are handled exclusively by the loopback service.
const catalog = {
  codex:['OpenAI','gpt-4.1-mini','Responses'],
  openrouter:['OpenRouter','openai/gpt-4.1-mini','Chat Completions'],
  anthropic:['Anthropic','claude-sonnet-4-6','Messages'],
  deepseek:['DeepSeek','deepseek-flash','Chat Completions'],
  opencode:['OpenCode Console','deepseek-v4-pro','Chat Completions'],
  ollama:['Ollama','','Local · 11434']
};
const profileRoles=[['main','Main Agent'],['planner','Planner'],['tasks','Task chats'],['workers','Review workers']];
function modelsView() {
  const profiles=[['local','Local commands'],...Object.entries(config.models)];
  return head('Models','Choose a provider and enter the model ID available to your account.',ui.returnTask?btn('task:'+ui.returnTask,icon('back')+'Back to '+esc(ui.returnTask),'secondary'):'')+
    (config.token?'<p>'+icon('lock',15)+' Keys stay in the local service until removed or the process exits. Each profile is shared by tabs on this computer.</p>':
    '<p class="hot">Launch the Python app to connect models. The standalone HTML works offline.</p>')+
    '<div class="modelCards">'+Object.entries(catalog).map(([id,[label,,type]])=>{
      const active=config.models[id];
      return '<section>'+line('<h3>'+label+'</h3>','<code>'+(active?'Configured':type)+'</code>')+
        '<p>'+esc(active?.split(' · ')[1]||(id==='ollama'?'Installed model · No key':'API key required'))+'</p><div class="row">'+
        btn('connect:'+id,icon(active?'edit':'plus',14)+(active?'Change':'Connect'),'subtle',config.token?'':'disabled')+
        (active?btn('probe:'+id,'Test','quiet')+tool('forget:'+id,'Disconnect '+label,'close'):'')+'</div></section>';
    }).join('')+'</div><h2>Assignments</h2><p>These choices apply to '+esc(c.name)+'. Local commands use no model. Automated reviews need a worker model.</p>'+
    profileRoles.map(([id,label])=>{
      const profile=c.models[id]||'local';
      const options=profile!=='local'&&!config.models[profile]?[...profiles,[profile,profile+' · Offline']]:profiles;
      return '<div class="settingsRow"><h3>'+label+'</h3>'+select('profile-'+id,label,options,profile)+'</div>';
    }).join('')+'<p>Chat shares the relevant brief, up to 12 records, 25 tasks, eligible memories and eight recent turns. Review jobs show a separate data preview before sending.</p>';
}
function connectModel(id) {
  if(!config.token || !Object.hasOwn(catalog,id))return;
  const [name,example]=catalog[id];
  const model=config.models[id]?.split(' · ')[1]||example;
  modal('Connect '+name,field('model','Model ID',model,'required maxlength="180" autocomplete="off" placeholder="Installed model name"')+
    (id==='ollama'?'<p>Use a model already installed in Ollama on this computer.</p>':
      field('key','API key','','type="password" maxlength="4096" required autocomplete="off" spellcheck="false"'))+
    '<label class="inlineCheck"><input name="assign" type="checkbox" '+(Object.keys(config.models).length?'':'checked')+'> Use for all roles in this project</label>'+
    '<p>Save for this process only. The optional connection test sends a short message and may use billable tokens.</p>',
    (v,form)=>{
      if(!v.model||id!=='ollama'&&!v.key)throw Error('Check the model and key.');
      if(form.elements.key)form.elements.key.value='';
      void updateProfile({provider:id,model:v.model,key:v.key},v.assign==='on');
    },'Save connection');
}
async function updateProfile(body,assign=false) {
  if(locked()) return notice('Finish running jobs and disconnect Telegram before changing connections.');
  const project=c;
  busy.add('connection');
  try {
    const next=await api('profile',body);
    Object.assign(config,next);
    if(project===c){
      for(const [role] of profileRoles){
        if(body.remove && c.models[role]===body.provider) delete c.models[role];
        if(assign)c.models[role]=body.provider;
      }
      save();
    }
    notice(body.remove?'Connection removed.':'Profile saved. Choose Test to verify it.');
  } catch(e){notice(e.message);}
  finally{busy.delete('connection');render();}
}
function probeModel(id) {
  modal('Test connection','<p>Send “Reply OK” to '+esc(config.models[id])+' without project data? Provider charges may apply.</p>',async()=>{
    if(busy.has('probe')) return;
    busy.add('probe');notice('Waiting for '+catalog[id][0]+'…');
    try{
      const answer=await api('chat',{provider:id,profile:config.models[id],role:'main',context:{},question:'Reply OK',limit:1024});
      notice('Response received · '+answer.model+' · '+usageLabel(answer.usage));
    }catch(e){notice(e.message);}
    finally{busy.delete('probe');render();}
  },'Send test');
}
function usageLabel(u){
  return u?u.input.toLocaleString('en')+' in · '+u.output.toLocaleString('en')+' out'+(u.cached?' · '+u.cached+' cached':''):'Usage unavailable';
}
