// Exports the actual example graph without a browser. Pipe stdout to rsvg-convert.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=['engine','icons','sample','projects','views','art-layout','graph'].map(k=>fs.readFileSync(path.join(__dirname,'src',k+'.js'),'utf8')).join('\n');
const svg=vm.runInNewContext(src+`
const sample=createProject({name:'Aster Store'},true);
graphLayout(sample,sample.findings,{task:{id:'T-6',name:'Staging review',ids:sample.findings.map(f=>f.id)},selected:'SEC-042',exporting:true});`,
{crypto:require('node:crypto'),document:{documentElement:{hasAttribute:()=>false}},location:{}});
process.stdout.write(svg);
