'use strict';
// Memory entries are curated locally. Only an explicit sharing mode can put them in model context.
function recallSettings(values={}){
  const n=Number(values.budget??1800);
  if(!Number.isInteger(n)||n<0||n>8000)throw Error('Use 0–8000 characters.');
  return {budget:n,prior:values.prior===true||values.prior==='on',project:values.project===true||values.project==='on'};
}
const expired=m=>!!m.expires&&Date.parse(m.expires)<=Date.now();
function recall(t,query,older=[]){
  const policy=recallSettings(c.recall);
  if(!policy.budget)return [];
  const terms=new Set(query.toLowerCase().match(/sec-\d+|[\p{L}\p{N}]{4,}/gu)||[]);
  function score(text){
    const words=new Set(text.toLowerCase().match(/sec-\d+|[\p{L}\p{N}]{4,}/gu)||[]);
    let value=0;
    for(const word of terms)if(words.has(word))value+=word.startsWith('sec-')?6:1;
    return value;
  }
  const candidates=(c.memory||[]).filter(m=>!expired(m)&&m.mode!=='Private'&&
    (m.task?m.task===t?.id:!t||policy.project)).map(m=>({text:m.text,score:m.mode==='Pinned'?10000:score(m.text)}));
  if(policy.prior)for(const m of older.slice(-120).reverse()){
    const text='Earlier '+m.role+' · '+m.text.slice(0,480);
    candidates.push({text,score:score(text)/2});
  }
  const selected=new Set();
  let remaining=policy.budget;
  for(const entry of candidates.sort((a,b)=>b.score-a.score)){
    if(!entry.score||entry.text.length>remaining||selected.has(entry.text))continue;
    selected.add(entry.text);remaining-=entry.text.length;
    if(selected.size>=8)break;
  }
  return [...selected];
}
function memoryDialog(index,source='Manual',initial=''){
  const old=c.memory?.[index],t=currentTask();
  const task=old?.task??t?.id??'';
  const levels=['Private','Relevant','Pinned'];
  modal(old?'Edit memory':'Add memory',
    '<p>'+esc(task||c.name)+' · '+esc(old?.source||source)+'</p>'+
    field('text','Decision or context',old?.text??initial.slice(0,1600),'required maxlength="1600" rows="5"',true)+
    '<label>Include in model requests'+select('mode','Sharing',levels,old?.mode||'Private')+'</label>'+
    '<p>Private stays local. Relevant uses matching words and record IDs. Pinned goes first within the budget. Expiry stops future recall and keeps history.</p>'+
    field('expires','Expires on · optional (UTC)',old?.expires?.slice(0,10)||'','type="date"'),
    v=>{
      if(!v.text||!levels.includes(v.mode))throw Error('Enter a memory and choose a sharing mode.');
      const entry={text:v.text,task,mode:v.mode,time:now(),source:old?.source||source,
        expires:v.expires?new Date(v.expires+'T23:59:59Z').toISOString():''};
      if(old)c.memory[index]=entry;else (c.memory??=[]).unshift(entry);
      log(task||'Memory','Memory saved · '+entry.mode);save();render();notice('Memory saved.');
    });
}
function memoryOptions(){
  const cfg=recallSettings(c.recall);
  modal('Context settings',field('budget','Memory characters per request · 0 disables recall',cfg.budget,'type="number" min="0" max="8000" required')+
    '<label class="inlineCheck"><input name="prior" type="checkbox" '+(cfg.prior?'checked':'')+'> Retrieve matching excerpts from older turns in the same model thread</label>'+
    '<label class="inlineCheck"><input name="project" type="checkbox" '+(cfg.project?'checked':'')+'> Share eligible project memories with all tasks in this project</label>'+
    '<p>Up to eight entries. Private notes and other tasks are excluded. This does not change the last eight chat turns, findings or the task brief.</p>',
    v=>{c.recall=recallSettings(v);save();render();});
}
function memoryView(t){
  const settings=recallSettings(c.recall);
  const items=(c.memory||[]).map((m,i)=>({m,i})).filter(({m})=>!t||m.task===t.id||!m.task);
  const entries=items.map(({m,i})=>'<section class="memoryLine">'+line(
    '<code>'+esc([m.task||'Project',m.source,expired(m)?'Expired':m.mode,m.expires?.slice(0,10)].filter(Boolean).join(' · '))+'</code>',
    '<div class="row">'+tool('remember:'+i,'Edit memory','edit')+tool('forgetMemory:'+i,'Remove memory','close')+'</div>')+
    '<p>'+esc(m.text)+'</p></section>').join('');
  return head('Memory',t?'New entries stay in '+t.id+'. Project sharing is '+(settings.project?'on.':'off.'):'Review saved decisions and manage versioned backups on this computer.',
    btn('remember',icon('plus')+'Add memory','primary'))+
    line('<code>'+settings.budget+' chars / request · Older chat recall '+(settings.prior?'on':'off')+'</code>',
      btn('recallSettings',icon('sliders')+'Context settings','subtle'))+
    (entries||empty('No saved decisions. Add one here or save a reply from Sessions.'))+
    (t?btn('page:Memory','Project memory and backups '+icon('next'),'quiet'):
      cloudPanel()+'<h2 class="gapHead">Local storage</h2><p>Working data lives in this browser without encryption. Encrypted versions are separate snapshots in the desktop app. Deleting the project here leaves those snapshots intact.</p>'+
      '<div class="actions2">'+btn('vaultSave',icon('lock')+'Save encrypted version','secondary',config.token?'':'disabled')+
      btn('vaultList','Restore from disk','secondary',config.token?'':'disabled')+btn('page:Reports','Portable backups','quiet')+'</div>'+
      '<p><code>'+c.tasks.length+' tasks · '+Object.keys(c.chats).length+' conversations · '+c.history.length+' imports · '+(new Blob([projectBackup(c)]).size/1024).toFixed(1)+' KiB exported</code></p>'+
      (config.token?'':'<p>Open the desktop app to use encrypted disk versions.</p>'));
}
const vaultMagic=[83,75,86,49];
async function vaultKey(password,salt){
  const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function sealBackup(text,password){
  const bytes=new TextEncoder().encode(text);
  if(bytes.length>24*1024*1024-48)throw Error('Too large for disk versions. Use Reports to save a file.');
  const header=crypto.getRandomValues(new Uint8Array(32));header.set(vaultMagic);
  const key=await vaultKey(password,header.slice(4,20));
  const result=await crypto.subtle.encrypt({name:'AES-GCM',iv:header.slice(20),additionalData:header},key,bytes);
  const out=new Uint8Array(32+result.byteLength);out.set(header);out.set(new Uint8Array(result),32);
  let binary='';
  for(let n=0;n<out.length;n+=16384)binary+=String.fromCharCode(...out.subarray(n,n+16384));
  return btoa(binary);
}
async function openSealed(data,password){
  const bytes=Uint8Array.from(atob(data),ch=>ch.charCodeAt(0));
  if(vaultMagic.some((b,i)=>bytes[i]!==b))throw Error('Unknown archive');
  const key=await vaultKey(password,bytes.slice(4,20));
  const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(20,32),additionalData:bytes.slice(0,32)},key,bytes.slice(32));
  return new TextDecoder().decode(clear);
}
function vaultPrompt(id,remote=false){
  const link=remote?cloud:null;
  if(remote&&!link)return notice('Connect Supabase first.');
  if(locked())return notice('Finish current work and disconnect Telegram first.');
  const pass=(name,title)=>field(name,title,'','required minlength="12" maxlength="256" type="password" autocomplete="off"');
  const destination=link?'Supabase · '+esc(link.ref)+' · '+esc(link.email):'the local SQLite database';
  modal(id?'Restore version #'+String(id).slice(0,8):'Save encrypted version',
    '<p>'+(id?'Restores a separate copy from '+destination+'. Model assignments stay off.':
    'Save all project data including notes and chats to '+destination+'? Use a separate passphrase. It cannot be recovered.')+'</p>'+
    pass('pass','Passphrase · at least 12 characters')+(id?'':pass('repeat','Repeat passphrase')),
    (v,form)=>{
      const password=form.elements.pass.value;
      if(password.length<12||(!id&&password!==form.elements.repeat.value))throw Error('Check the passphrase and confirmation.');
      form.reset();
      void vaultTransfer(id,password,link);
    },id?'Restore as copy':'Encrypt and save');
}
async function vaultTransfer(id,password,link=null){
  const transfer=body=>link?api('cloud',{...body,session:link.session}):api('vault',body);
  busy.add('vault');
  try{
    if(id){
      const response=await transfer({action:'read',id});
      const copy=decodeBackup(await openSealed(response.data,password));
      busy.delete('vault');
      if(locked())return notice('Finish active work before restoring.');
      activate(copy);save();notice('Restored as a separate review.');
    }else{
      const tag=c.key.replaceAll('-','').slice(0,12);
      const data=await sealBackup(projectBackup(c),password);
      if(link&&data.length>5592408)throw Error('Supabase version limit is 4 MiB. Use a disk version.');
      const result=await transfer({action:'save',tag,data});
      notice('Saved '+(link?'to Supabase':'on disk')+' · #'+String(result.id).slice(0,8)+' · '+tag);
    }
  }catch(e){notice(id&&e.name!=='Error'?'Unable to restore. Check the passphrase and version.':e.message);}
  finally{busy.delete('vault');render();}
}
async function vaultList(before){
  try{
    const {versions}=await api('vault',{action:'list',before});
    const current=c.key.replaceAll('-','').slice(0,12);
    modal('Encrypted versions',versions.map(v=>row('vaultRead:'+v.id,'lock','#'+v.id+' · '+(v.tag===current?c.name:v.tag),
      new Date(v.time*1000).toLocaleString()+' · '+Math.ceil(v.size/1024)+' KiB')).join('')+
      (versions.length===50?btn('vaultList:'+versions.at(-1).id,'Older versions','quiet'):'')||empty('No versions saved on this computer.'));
  }catch(e){notice(e.message);}
}
