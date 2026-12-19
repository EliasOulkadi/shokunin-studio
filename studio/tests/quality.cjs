// Run against any compatible release: node studio/tests/quality.cjs /path/to/engine.cjs
const engine=require(process.argv[2]||'../src/engine.js');
const assert=require('node:assert/strict');
const test=require('node:test');
const batch=(findings,source='team')=>engine.parse({findings},source);
const a={asset:'archive',rule:'ttl',name:'Retention',observed:'9 days',level:'low',fix:'See policy'};
const b={...a,observed:'14 days',level:'high',fix:'Review schedule'};
const combined=()=>engine.merge([batch([a],'a'),batch([b],'b')]).findings[0];
test('Conflicting reports preserve both observations with their sources',()=>{
  const item=combined();
  assert.ok(item.conflicts);
  assert.deepEqual(item.variants.map(x=>[x.source,x.observed]),[['b','14 days'],['a','9 days']]);
});
test('Highest severity uses evidence and recommendation from the same observation',()=>{
  const item=combined();
  assert.deepEqual([item.level,item.observed,item.fix],['High','14 days','Review schedule']);
});
test('Changing file selection order does not change the result',()=>{
  assert.deepEqual(combined(),engine.merge([batch([b],'b'),batch([a],'a')]).findings[0]);
});
test('Interrupted SARIF runs cannot replace a snapshot',()=>{
  assert.throws(()=>engine.parse({runs:[{tool:{driver:{name:'Example'}},invocations:[{executionSuccessful:false}],results:[]}]}));
});
test('Empty SARIF run list is not a successful report',()=>assert.throws(()=>engine.parse({runs:[]})));
test('SARIF retains each reported artifact location',()=>{
  const locations=['one.ts','two.ts'].map(uri=>({physicalLocation:{artifactLocation:{uri}}}));
  const run={tool:{driver:{name:'Example'}},results:[{message:{text:'Sample'},locations}]};
  const items=engine.parse({runs:[run]},'files').rows;
  assert.deepEqual(items.map(f=>f.asset),['one.ts','two.ts']);
});
test('Trivy distinguishes two installed package paths',()=>{
  const group={Target:'fixture',Vulnerabilities:['a','b'].map(PkgPath=>({VulnerabilityID:'EX-1',PkgName:'widget',PkgPath}))};
  assert.equal(engine.merge([engine.parse({Results:[group]},'sample')]).findings.length,2);
});
test('Malformed score cannot hide a valid severity label',()=>{
  assert.equal(batch([{...a,score:'  ',level:'critical'}]).rows[0].level,'Critical');
});
test('Explicit chat reference has priority over the first twelve records',()=>{
  const c=engine.merge([batch(Array.from({length:28},(_,i)=>({...a,asset:'item'+i})))]);
  c.tasks=[];
  assert.equal(engine.context(c,'main','SEC-001','Evidence for sec-028?').findings[0].id,'SEC-028');
});
test('A finding that returns after a gap keeps its ID, owner and note, and reopens',()=>{
  const old=engine.merge([batch([a])]).findings;
  Object.assign(old[0],{owner:'Reviewers',note:'Verify in Q4',state:'Dismissed'});
  const next=engine.merge([batch([a])],[],1,[{previous:[]},{previous:old}]).findings[0];
  assert.deepEqual([next.id,next.delta,next.owner,next.note,next.state],['SEC-001','Reopened','Reviewers','Verify in Q4','In review']);
});
