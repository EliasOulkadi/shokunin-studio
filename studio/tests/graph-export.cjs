// Render the real graph component with synthetic data for offline layout checks.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=['engine','icons','sample','projects','views','art-layout','graph','task','memory','sessions','journey'].map(k=>fs.readFileSync(path.join(__dirname,'../src',k+'.js'),'utf8')).join('\n');
const svg=vm.runInNewContext(src+`
c=createProject({name:'Aster Store'},true);
const t={id:'T-6',name:'Release readiness',state:'In progress',ids:c.findings.slice(0,4).map(f=>f.id),goal:'Session controls\\nReview data handling',scope:'Synthetic records',limits:readLimits()};
c.tasks.push(t);
ui.page='Tasks';ui.taskId=t.id;
const items=taskItems(t);
t.runs=[{jobs:goalList(t).map((title,i)=>({kind:'reviewer',slot:i+1,state:'Queued',title,context:goalContext(t,title,items.slice(i*2,i*2+2),2)}))}];
journeySVG(journeyData(t),true).svg;`,{crypto:require('node:crypto'),document:{documentElement:{dataset:{theme:'dark'},hasAttribute:()=>false}},location:{}});
process.stdout.write(svg);
