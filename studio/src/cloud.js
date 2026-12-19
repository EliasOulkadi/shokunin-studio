'use strict';
// This handle only works with the process that issued it. Never serialize it in a project.
let cloud=null;
const cloudDDL='STUDIO_MIGRATION_HERE';
function cloudPanel(){
  const controls=cloud
    ?btn('cloudSave',icon('lock')+'Save to Supabase','primary')+
      btn('cloudList',icon('archive')+'Restore from Supabase','secondary')+
      btn('cloudLogout','Disconnect','quiet')
    :btn('cloudLogin',icon('db')+'Connect Supabase','primary',config.token?'':'disabled');
  return '<section class="cloudPanel">'+line('<h2>Supabase</h2>',
    '<code>'+esc(cloud?cloud.ref:config.token?'Not connected':'Desktop service required')+'</code>')+
    '<p>'+(cloud?'Signed in as '+esc(cloud.email)+'. Account access ends by '+esc(new Date(cloud.until).toLocaleTimeString())+'. ':
    'Use a hosted Supabase project and a confirmed app user. ')+
    'Only versions you choose to save are uploaded. Projects are encrypted in this browser before transfer. Limit 4 MiB per version.</p>'+
    '<div class="actions2">'+controls+btn('cloudSetup','Setup SQL','subtle')+'</div></section>';
}
function cloudSetup(){
  modal('Set up Supabase','<p>Run this migration once in the SQL Editor of a test project. It creates a new table with per-user policies. Then create a confirmed user in Authentication → Users.</p>'+
    '<pre class="recordCode">'+esc(cloudDDL)+'</pre>'+btn('cloudCopy','Copy SQL','secondary')+
    (config.token&&!cloud?btn('cloudLogin','Continue to sign in','quiet'):''));
}
function cloudLogin(){
  if(!config.token||cloud)return;
  modal('Connect Supabase',
    '<p>Sign in with a user from your project’s Authentication panel. Do not enter your Supabase dashboard password. Only use your own project URL.</p>'+
    field('url','Project URL','','required type="url" autocomplete="off" placeholder="https://….supabase.co"')+
    field('key','Publishable key','','required autocomplete="off" spellcheck="false" placeholder="sb_publishable_…"')+
    field('email','App user email','','required type="email" autocomplete="off"')+
    field('pass','App user password','','required type="password" autocomplete="off"')+
    '<p>Studio forwards these credentials through the desktop service to Supabase Auth. This checks table access without uploading a project.</p>',
    (v,form)=>{
      const password=form.elements.pass.value;
      if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(v.url))throw Error('Use the Project URL shown under Connect in Supabase.');
      if(!v.key.startsWith('sb_publishable_'))throw Error('A publishable key is required. Never paste an admin key.');
      if(!password)throw Error('Enter the app user password.');
      form.reset();
      void cloudConnect({action:'login',url:v.url,key:v.key,email:v.email,password});
    },'Sign in and test');
}
async function cloudConnect(credentials){
  if(busy.has('cloud'))return;
  busy.add('cloud');notice('Checking Supabase access…');
  try{
    const reply=await api('cloud',credentials);
    cloud={session:reply.session,ref:reply.ref,email:credentials.email,until:Date.now()+reply.expires*1000};
    notice('Connected. The snapshot table is readable.');
  }catch(e){notice(e.message);}
  finally{busy.delete('cloud');render();}
}
async function cloudLogout(){
  if(busy.has('vault')||busy.has('cloud'))return notice('Wait for the current transfer to finish.');
  const link=cloud;
  cloud=null;render();
  if(!link)return;
  try{await api('cloud',{action:'logout',session:link.session});notice('Disconnected.');}
  catch{notice('Local connection removed. Remote sign-out could not be verified.');}
}
async function cloudVersions(offset=0){
  if(!cloud||busy.has('cloud'))return;
  busy.add('cloud');
  try{
    const response=await api('cloud',{action:'list',session:cloud.session,offset});
    const tag=c.key.replaceAll('-','').slice(0,12);
    const rows=response.versions.map(v=>row('cloudRead:'+v.id,'lock',v.tag===tag?c.name:v.tag,
      new Date(v.time*1000).toLocaleString()+' · '+Math.ceil(v.size/1024)+' KiB encoded')).join('');
    modal('Supabase versions',(rows||empty('No versions found for this account.'))+
      (offset?btn('cloudList:'+(offset-50),'Newer','quiet'):'')+
      (response.more?btn('cloudList:'+(offset+50),'Older','quiet'):''));
  }catch(e){notice(e.message);}
  finally{busy.delete('cloud');}
}
