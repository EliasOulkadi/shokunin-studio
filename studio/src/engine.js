'use strict';
// Self-contained so the same parser can run in a Web Worker and in Node tests.
function reviewEngine() {
  const levels = ['Critical', 'High', 'Medium', 'Low', 'Info', 'Unknown'];
  const states = ['In review', 'Confirmed', 'Fixed', 'Dismissed'];
  const clean = v => typeof v === 'string' ? v.trim() : '';
  function severity(value, score) {
    if ((typeof score==='number'||clean(score)) && Number.isFinite(Number(score))) {
      const n = Number(score);
      if (n >= 0 && n <= 10) return levels[n >= 9 ? 0 : n >= 7 ? 1 : n >= 4 ? 2 : n > 0 ? 3 : 4];
    }
    const label = clean(value).toLowerCase();
    return levels.find(x => x.toLowerCase() === label) ||
      new Map([['error','High'],['warning','Medium'],['note','Low'],['none','Info']]).get(label) || 'Unknown';
  }
  function parse(data, source) {
    const rows = [];
    let format, passed = 0;
    function add(row) {
      if (!clean(row.asset) || !clean(row.name)) throw Error('Each finding needs an asset and a title.');
      const item = {source, format, level:severity(row.level, row.score)};
      for (const key of ['asset','name','rule','location','impact','fix','expected','observed','owner','test','fingerprint']) {
        item[key] = clean(row[key]);
      }
      item.rule ||= item.name;
      item.identity = JSON.stringify([format, item.rule, item.asset, item.fingerprint || item.location || item.name]);
      rows.push(item);
    }
    if (Array.isArray(data?.runs)) {
      format = 'SARIF';
      if (!data.runs.length) throw Error('This SARIF report contains no runs.');
      for (const run of data.runs) {
        const driver = run?.tool?.driver;
        if (!driver?.name || !Array.isArray(run.results)) throw Error('Incomplete SARIF run. Include the tool and results.');
        if (run.invocations?.some(i=>i.executionSuccessful===false)) {
          throw Error('The reporting tool marked this SARIF run unsuccessful. Existing findings kept.');
        }
        const rules = new Map((driver.rules || []).map(r => [r.id, r]));
        for (const result of run.results) {
          if (['pass','notApplicable','open'].includes(result.kind) || result.baselineState === 'absent') continue;
          const rule = rules.get(result.ruleId) || driver.rules?.[result.ruleIndex];
          const locations=result.locations||[];
          if (!Array.isArray(locations)) throw Error('Invalid SARIF locations.');
          for (const entry of locations.length?locations:[null]) {
            const loc = entry?.physicalLocation;
            const region = loc?.region;
            const artifact = loc?.artifactLocation;
            const id = result.ruleId || rule?.id;
            const message = result.message?.text || result.message?.markdown;
            add({
              rule:id ? driver.name + ' · ' + id : message, name:rule?.shortDescription?.text || message || id,
              asset:artifact?.uri || run.artifacts?.[artifact?.index]?.location?.uri || driver.name,
              location:region?.startLine ? 'L' + region.startLine + (region.startColumn ? ':' + region.startColumn : '') : '',
              fingerprint:locations.length>1?'':result.partialFingerprints?.primaryLocationLineHash,
              level:result.level || rule?.defaultConfiguration?.level || 'warning',
              score:result.properties?.['security-severity'] ?? rule?.properties?.['security-severity'],
              impact:message, fix:rule?.help?.text || rule?.help?.markdown,
              observed:result.suppressions?.length ? 'Suppressed in source. Check the original decision.' : message
            });
          }
        }
      }
    } else if (Array.isArray(data?.Results)) {
      format = 'Trivy';
      for (const group of data.Results) {
        if (!clean(group.Target) || group.Secrets?.length || group.Licenses?.length) {
          throw Error('Use a Trivy report with package vulnerabilities or misconfigurations only.');
        }
        for (const v of group.Vulnerabilities || []) {
          add({asset:group.Target, name:v.Title || v.VulnerabilityID, rule:v.VulnerabilityID,
            location:[v.PkgName,v.PkgPath].map(clean).filter(Boolean).join(' · '),
            level:v.Severity, impact:v.Description, observed:v.InstalledVersion, expected:v.FixedVersion,
            fix:v.FixedVersion ? 'Review the published fix for ' + v.PkgName + ' (' + v.FixedVersion + ').' : ''});
        }
        for (const m of group.Misconfigurations || []) {
          if (m.Status && m.Status !== 'FAIL') continue;
          add({asset:group.Target, name:m.Title || m.ID, rule:m.ID, location:m.CauseMetadata?.Resource,
            level:m.Severity, impact:m.Description, observed:m.Message, fix:m.Resolution});
        }
      }
    } else if (Array.isArray(data?.findings)) {
      format = 'Studio';
      for (const f of data.findings) {
        add({...f, name:f.name || f.title, level:f.level || f.severity, impact:f.impact || f.description});
      }
    } else if (Array.isArray(data?.observations)) {
      format = 'Comparison';
      for (const obs of data.observations) {
        if (!clean(obs.expected) || !clean(obs.observed) || !clean(obs.name) || !clean(obs.asset)) {
          throw Error('Each observation needs a name, asset, expected and observed text.');
        }
        if (clean(obs.expected) === clean(obs.observed)) passed++;
        else add(obs);
      }
    } else throw Error('Choose a SARIF, Trivy JSON, Studio findings or observations file.');
    return {source, format, rows, passed};
  }
  const active = f => !['Fixed','Dismissed'].includes(f.state);
  const order = (a,b) => Number(active(b)) - Number(active(a)) || levels.indexOf(a.level) - levels.indexOf(b.level);
  const actionable = f => f.state !== 'Dismissed' && (f.conflicts || !f.observed && !f.impact || !f.fix || !f.owner);
  const proofKeys=['level','observed','expected','impact','location','fix','test'];
  const signature = f=>JSON.stringify(proofKeys.map(k=>f[k]||''));
  const proofSet = f=>JSON.stringify([...new Set((f.variants||[f]).map(signature))].sort());
  function merge(batches, previous=[], counter=0, history=[], append=false) {
    const before = new Map(previous.map(f => [f.identity, f]));
    const all = new Map();
    for (const {rows} of batches) {
      for (const r of rows) {
        if (!all.has(r.identity)) all.set(r.identity,[]);
        all.get(r.identity).push(r);
      }
    }
    // History is newest first. Restore decisions only for continuously present records.
    const wanted=new Set([...all.keys()].filter(k=>!before.has(k)));
    const recovered=new Map();
    for (const run of history) {
      if(!wanted.size) break;
      for (const f of run.previous) if(wanted.delete(f.identity)) recovered.set(f.identity,f);
    }
    const findings = [];
    for (const [identity,records] of all) {
      // An incremental import replaces the sources it contains, retaining other sources.
      const current=before.get(identity);
      if(append&&current) {
        const supplied=new Set(records.map(r=>r.source));
        const retained=current.variants||current.sources.map(source=>({...current,source}));
        for(const v of retained) if(!supplied.has(v.source)) {
          const prior={source:v.source,format:current.format,identity,asset:current.asset,rule:current.rule,
            name:v.name,owner:current.owner,fingerprint:current.fingerprint,taskKey:current.taskKey};
          for(const k of proofKeys) prior[k]=v[k]||'';
          records.push(prior);
        }
      }
      // Always show a single intact observation. Never pair a score with a different source's fix.
      records.sort((a,b)=>order(a,b)||a.source.localeCompare(b.source,'en')||
        signature(a).localeCompare(signature(b),'en')||a.name.localeCompare(b.name,'en'));
      const item={...records[0],copies:records.length,sources:[...new Set(records.map(r=>r.source))]};
      if(records.length>1) {
        item.variants=records.map(r=>Object.fromEntries(['source','name',...proofKeys].map(k=>[k,r[k]])));
        item.conflicts=new Set(records.map(signature)).size>1;
      }
      const old = before.get(identity)||recovered.get(identity);
      const changed = old && proofSet(item)!==proofSet(old);
      const reopened = old?.state==='Fixed'||recovered.has(identity);
      const state = old && !changed && !reopened ? old.state : 'In review';
      const id = old?.id || 'SEC-' + String(++counter).padStart(3,'0');
      findings.push({...item, id, state, owner:old?.owner || item.owner, note:old?.note || '',
        delta:!old ? 'New' : reopened ? 'Reopened' : changed ? 'Changed' : 'Repeated'});
      before.delete(item.identity);
    }
    return {findings:findings.sort(order), missing:[...before.values()].map(({id,name,asset})=>({id,name,asset})), counter};
  }
  function plan(findings) {
    const groups = new Map();
    for (const f of [...findings].sort(order).filter(active)) {
      if (!groups.has(f.asset)) groups.set(f.asset, []);
      groups.get(f.asset).push(f);
    }
    return [...groups].map(([asset,items])=>({
      name:'Review ' + asset, ids:items.map(f=>f.id), asset, level:items[0].level,
      gaps:items.filter(actionable).length, state:'Open'
    }));
  }
  function context(c, role, selected, question='') {
    const task = c.tasks.find(t=>t.id===role.split('/')[0]);
    const ids = task ? new Set(task.ids) : null;
    const items = ids ? c.findings.filter(f=>ids.has(f.id)) : c.findings;
    const requested=[...new Set(question.toUpperCase().match(/\bSEC-\d+\b/g)||[])].slice(0,12);
    const refs=requested.map(id=>items.find(f=>f.id===id)).filter(Boolean);
    const first = items.find(f=>f.id===selected) || items.find(active) || items[0];
    const top = [...new Set([...refs,first,...items.filter(active),...items])].filter(Boolean).slice(0,12);
    const list = (task ? [task] : c.tasks).slice(0,25).map(({id,name,state})=>({id,name,state}));
    const clip = s => clean(s).slice(0,480);
    return {project:clip(c.name), goal:clean((task||c).goal), scope:clean((task||c).scope), sample:c.sample,
      total:items.length, open:items.filter(active).length, tasks:list, omitted:items.length-top.length,
      disagreements:top.filter(f=>f.conflicts).map(f=>f.id),
      findings:top.map(f=>Object.fromEntries(['id','name','asset','level','state','impact','expected','observed','fix','location','rule','test'].map(k=>[k,clip(f[k])])))};
  }
  function answer(c, role, question, selected) {
    const ctx = context(c,role,selected,question);
    const task = c.tasks.find(t=>t.id===role.split('/')[0]);
    const es = /[¿áéíóúñ]|\b(que|como|estado|situacion|resumen|planificar|evidencia|tareas?|prioridad|hola|dame|hay|fallos?|soluci[oó]n|arreglar)\b/i.test(question);
    const tr = (en,spanish) => es ? spanish : en;
    const ref = question.toUpperCase().match(/\bSEC-\d+\b/)?.[0];
    const f = ref ? c.findings.find(f=>f.id===ref && (!task || task.ids.includes(ref))) : ctx.findings[0];
    const status = tr(`${ctx.open} of ${ctx.total} findings open.`,`${ctx.open} de ${ctx.total} hallazgos abiertos.`);
    const intro = task ? `${task.id} · ${task.name} · ${task.state}\n` : '';
    if (ref && !f) return tr('No such finding in this thread.','Ese hallazgo no está en este hilo.');
    if (/\b(goals?|scope|objetivos?|metas?|alcance|limits?|limitations?|limitaciones|restricciones)\b/i.test(question)) return [ctx.goal,ctx.scope].filter(Boolean).join('\n') || tr('No brief yet.','Sin objetivo definido.');
    if (!ref && task && (role.endsWith('/planner')||/plan/i.test(question))) {
      const linked=new Set(task.ids); const rows=c.findings.filter(f=>linked.has(f.id)&&active(f));
      return [intro,ctx.goal,ctx.scope,status,...rows.slice(0,12).map(f=>f.id+' · '+(f.fix||f.name)),
        rows.length>12?'+'+(rows.length-12):''].filter(Boolean).join('\n');
    }
    if (!ref && !task && (role==='planner' || /plan|tarea|task/i.test(question))) {
      const list = c.tasks.filter(t=>t.state!=='Done');
      return [c.goal, status, ...list.slice(0,8).map(t=>`${t.id} · ${t.name} · ${t.state} (${t.ids.length})`),
        list.length>8 ? '+'+(list.length-8) : '',list.length ? tr('Open a task to discuss its evidence.','Abre una tarea para revisar sus evidencias.') :
          tr('No pending tasks.','Sin tareas pendientes.')].filter(Boolean).join('\n');
    }
    if (!f) return intro+status+' '+tr('Load a report or add a finding.','Importa un informe o añade un hallazgo.');
    const header = `${f.id} · ${f.name} · ${f.level} · ${f.state}\n${f.asset} ${f.location}`+
      (ctx.disagreements.includes(f.id)?tr('\nSources differ. Check the original records.','\nLas fuentes discrepan. Revisa los registros originales.'):'');
    const proof = [f.impact, f.expected && tr('Expected ','Esperado ')+f.expected, f.observed && f.impact!==f.observed && tr('Observed ','Observado ')+f.observed].filter(Boolean).join('\n');
    const fix = [f.fix,f.test].filter(Boolean).join('\n');
    if (/fix|remedi|repair|arregl|soluci|correg|mitig/i.test(question)) return intro+header+'\n'+(fix || tr('No fix provided by the source.','La fuente no propone una corrección.'));
    if (ref || /eviden|proof|observ/i.test(question)) return intro+header+'\n'+(proof || tr('No observation provided.','Sin observación registrada.'));
    return intro + status + '\n\n' + header + '\n' + (proof || fix) + '\n\n' +
      tr('Local commands · status, plan, evidence, fix, scope or a finding ID.', 'Consultas locales · estado, plan, evidencia, solución, alcance o ID.');
  }
  return {levels, states, parse, order, active, actionable, merge, plan, context, answer};
}
if (typeof module !== 'undefined') module.exports = reviewEngine();
