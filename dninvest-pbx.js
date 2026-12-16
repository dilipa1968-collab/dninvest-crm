/* ═══════════════════════════════════════════════════════════════════════════
   📞 PBX CALL IMPORT (16-Dec-2026)
   Office telephony (PBX) ki call report Excel upload karke har call ko sahi
   client ke saath jod do.

   • Matching:  1) Client Code (PBX me jo number "221152 [437-437_BHARAT]" me
                   aata hai) → Equity Client Code
                2) Code nahi mila / [Not Available] → mobile (last 10 digit)
                   → Equity + MF dono (mobile + alt mobile)
   • Storage:   call_logs (850 KB wala live doc) ko HAATH NAHI lagata — warna
                RM ke likhe notes jaldi prune ho jaate. PBX calls apne alag
                month-wise archive me jaati hain:
                    crm_data/logarch_pbx_calls_<YYYY-MM>_p1, p2 ...
                    crm_data/logarch_pbx_calls_index
                (DB.archiveLogs wala hi mechanism — har call ki PBX ID se
                dedupe, isliye same file do baar upload karna safe hai.)
   • Client:    sirf "Connected" calls par last_call_date aage badhti hai
                (agar PBX date naya ho). Remarks / Next Call / Follow-up
                status / remarks streak bilkul nahi chhuta.
   • History:   Client Detail (viewClient) me neeche "📞 PBX Calls" section.
   • Verify:    RM ke Last Call / call log ko PBX se milao — table me ✅🟠❌❔
                icon + 🔍 Call Verification report (niche section dekhein).
   • RM naam:   PBX agent naam (BHARAT, POOJA…) → CRM user. Auto-match +
                upload ke waqt dropdown; mapping crm_data/pbx_settings me save.
   ═══════════════════════════════════════════════════════════════════════════ */
window.PBX = (function(){
  const KEY = 'pbx_calls';
  let parsed = null;      // {calls:[...], dupes:n, bad:n}
  let rmMap = {};         // AGENT → CRM user name ('' = as-is)
  let rmMapLoaded = false;

  const esc = s => (typeof escapeHtml==='function') ? escapeHtml(String(s==null?'':s)) : String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cur = () => (typeof CU!=='undefined' ? CU : null);
  const canUse = () => { const u=cur(); return !!u && (u.role==='admin' || u.role==='backoffice' || u.backoffice_access===true); };
  const clean = v => String(v==null?'':v).replace(/ /g,' ').replace(/\s+/g,' ').trim();
  const mob10 = v => { let d=String(v||'').replace(/\D/g,''); if(d.length>10) d=d.slice(-10); return d.length===10 ? d : ''; };
  const normCode = v => String(v==null?'':v).replace(/\s+/g,'').toUpperCase().replace(/^0+(?=\d)/,'');

  // ── Button visibility (login/logout dono par sahi rahe) ──────────────────
  setInterval(()=>{
    const b=document.getElementById('pbxImportBtn'); if(!b) return;
    const want = canUse() ? 'inline-flex' : 'none';
    if(b.style.display!==want) b.style.display=want;
  }, 1500);

  // ── Modal (JS se banta hai, index.html halka rahe) ───────────────────────
  function ensureModal(){
    if(document.getElementById('pbxModal')) return;
    const d=document.createElement('div');
    d.className='modal-overlay'; d.id='pbxModal';
    d.onclick=e=>{ if(e.target===d) closeModal('pbxModal'); };
    d.innerHTML=`
    <div class="modal wide" style="width:min(1100px,96vw);max-width:96vw">
      <div class="modal-hdr"><h3>📞 PBX Call Import</h3><button class="modal-close" onclick="closeModal('pbxModal')">×</button></div>
      <div class="modal-body">
        <p style="color:var(--gray);font-size:.84rem;margin-bottom:10px">
          Office PBX ki <b>call report</b> Excel upload karein (copy-paste wali file bhi chalegi — khiske hue columns khud pakad liye jaate hain).
          Calls <b>Client Code</b> se, warna <b>mobile number</b> se client ke saath judengi. Sirf <b>Connected</b> calls par client ki <b>Last Call Date</b> update hogi —
          Remarks / Next Call / Follow-up status nahi badlenge. Same file dobara upload karne par duplicate nahi banega.
        </p>
        <div class="import-zone" onclick="document.getElementById('pbx-file').click()">
          📞 PBX call report Excel yahan drag karein ya click karke chunein
          <input type="file" id="pbx-file" accept=".xlsx,.xls,.csv" style="display:none" onchange="PBX.handleFile(this)">
        </div>
        <div id="pbx-preview" style="margin-top:12px"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" onclick="closeModal('pbxModal')">Cancel</button>
        <button class="btn btn-teal" id="pbxImportGo" onclick="PBX.doImport()" disabled>Import Calls</button>
      </div>
    </div>`;
    document.body.appendChild(d);
  }

  async function loadRmMap(){
    if(rmMapLoaded) return;
    try{
      await window.waitForFdb(8000);
      if(window.fdb){
        const doc = await fdb.collection('crm_data').doc('pbx_settings').get();
        rmMap = (doc.exists && doc.data() && doc.data().data && doc.data().data.rmMap) ? doc.data().data.rmMap : {};
      }
      rmMapLoaded = true;
    }catch(e){ console.log('pbx_settings load err',e); }
  }
  async function saveRmMap(){
    try{ if(window.fdb) await fdb.collection('crm_data').doc('pbx_settings').set({data:{rmMap}, updated:new Date().toISOString()},{merge:true}); }
    catch(e){ console.log('pbx_settings save err',e); }
  }

  async function open(){
    if(!canUse()){ toast('PBX import sirf Admin / Back Office ke liye hai','error'); return; }
    ensureModal();
    parsed=null;
    document.getElementById('pbx-preview').innerHTML='';
    document.getElementById('pbxImportGo').disabled=true;
    document.getElementById('pbx-file').value='';
    document.getElementById('pbxModal').classList.add('open');
    loadRmMap();
  }

  // ── PARSER ───────────────────────────────────────────────────────────────
  // Har row ke cells ko pattern se pehchanta hai, column position par depend
  // nahi karta (web page se copy-paste me columns khisak jaate hain).
  const RX_ID    = /^(\d+)\s*\[(\d+)\]$/;                                   // "1 [123273683]"
  const RX_DT    = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?/;
  const RX_AGENT = /^(.*?)\s*\[\s*[\w-]*?_([A-Za-z][A-Za-z .]*)\s*\]\s*$/;   // "221152 [437-437_BHARAT]"
  const RX_DIR   = /^(incoming|outgoing|inbound|outbound)$/i;
  const RX_DUR   = /^(?:(\d+)\s*hr?s?\s*)?(?:(\d+)\s*min\s*)?(?:(\d+)\s*sec)?$/i;
  const RX_HMS   = /^(\d{1,2}):(\d{2}):(\d{2})$/;
  const RX_STAT  = /connected|missed|failed|no ?answer|busy|abandon|unanswered|not connected|rejected|cancel/i;
  const pad = n => String(n).padStart(2,'0');

  function fromDateObj(v){
    return {date:`${v.getFullYear()}-${pad(v.getMonth()+1)}-${pad(v.getDate())}`, time:`${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}`};
  }

  function parseRow(cells){
    const c = {};
    const nums = [];
    for(const raw of cells){
      if(raw instanceof Date && !isNaN(raw)){ if(!c.date){ Object.assign(c, fromDateObj(raw)); } continue; }
      const v = clean(raw);
      if(!v) continue;
      let m;
      if(!c.call_id && (m=v.match(RX_ID))){ c.sr=m[1]; c.call_id=m[2]; continue; }
      if(!c.date && (m=v.match(RX_DT))){
        c.date=`${m[3]}-${pad(m[2])}-${pad(m[1])}`; c.time=`${pad(m[4])}:${m[5]}:${m[6]||'00'}`; continue;
      }
      if(!c.agent && (m=v.match(RX_AGENT)) && !/^trunk/i.test(v)){
        c.agent = m[2].trim().toUpperCase();
        const code = m[1].trim();
        c.pbx_code = (/not\s*available/i.test(code) || !code) ? '' : code.replace(/[\[\]]/g,'').trim();
        continue;
      }
      if(/^trunk/i.test(v)){ c.trunk=v; continue; }
      if(!c.dir && RX_DIR.test(v)){ c.dir = /^(incoming|inbound)$/i.test(v)?'Incoming':'Outgoing'; continue; }
      if(c.dur==null && /\d/.test(v) && (m=v.match(RX_DUR)) && /(min|sec|hr)/i.test(v)){
        c.dur_sec = (+(m[1]||0))*3600 + (+(m[2]||0))*60 + (+(m[3]||0)); c.dur=v; continue;
      }
      if(c.dur==null && c.date && (m=v.match(RX_HMS))){ c.dur_sec=(+m[1])*3600+(+m[2])*60+(+m[3]); c.dur=v; continue; }
      if(!c.status && RX_STAT.test(v) && v.length<30){ c.status = v.replace(/\b\w/g,x=>x.toUpperCase()).replace(/\B\w/g,x=>x.toLowerCase()); continue; }
      if(/^\+?\d[\d\s-]{3,14}$/.test(v)){ nums.push(v.replace(/\D/g,'')); continue; }
    }
    if(!c.date) return null;                       // date ke bina call nahi maante
    c.number = nums.find(n=>n.length>=10) || nums[0] || '';
    c.mobile = mob10(c.number);
    if(!c.status) c.status = (c.dur_sec>0) ? 'Connected' : 'Unknown';
    if(!c.call_id) c.call_id = 'x'+[c.date,c.time,c.agent||'',c.number].join('_');
    return c;
  }

  function handleFile(input){
    const file=input.files[0]; if(!file) return;
    if(typeof XLSX==='undefined'){ toast('Excel library abhi load nahi hui — 2 sec baad dobara try karein','error'); return; }
    const reader=new FileReader();
    reader.onload=async e=>{
      try{
        const wb=XLSX.read(e.target.result,{type:'binary',cellDates:true});
        const byId={}; let dupes=0, bad=0;
        wb.SheetNames.forEach(sn=>{
          const rows=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:'',raw:true});
          rows.forEach(r=>{
            const nonEmpty=r.filter(x=>clean(x)!=='' || x instanceof Date);
            if(nonEmpty.length<3) return;
            const c=parseRow(r);
            if(!c){ if(nonEmpty.length>=5) bad++; return; }
            if(byId[c.call_id]) { dupes++; return; }
            byId[c.call_id]=c;
          });
        });
        const calls=Object.values(byId).sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
        if(!calls.length){ document.getElementById('pbx-preview').innerHTML='<p style="color:var(--red)">❌ Is file me koi call nahi mili. Kya ye PBX ki call report hai?</p>'; return; }
        await loadRmMap();
        matchAll(calls);
        parsed={calls,dupes,bad};
        renderPreview();
      }catch(err){
        console.log(err);
        document.getElementById('pbx-preview').innerHTML='<p style="color:var(--red)">❌ File padhne me dikkat: '+esc(err.message||err)+'</p>';
      }
    };
    reader.readAsBinaryString(file);
  }

  // ── MATCHING ─────────────────────────────────────────────────────────────
  function buildIndex(){
    const byCode={}, byMob={};
    const add=(seg,c)=>{
      const ref={seg,id:c.id,name:c.name||'',rm:c.rm||''};
      if(seg==='equity' && c.code) (byCode[normCode(c.code)]=byCode[normCode(c.code)]||[]).push(ref);
      [c.mobile,c.alt_mobile].forEach(m=>{ const k=mob10(m); if(k) (byMob[k]=byMob[k]||[]).push(ref); });
    };
    (DB.get('eq_clients')||[]).forEach(c=>add('equity',c));
    (DB.get('mf_clients')||[]).forEach(c=>add('mf',c));
    return {byCode,byMob};
  }
  function matchAll(calls){
    const {byCode,byMob}=buildIndex();
    calls.forEach(c=>{
      c.matches=[]; c.match_by='';
      if(c.pbx_code && byCode[normCode(c.pbx_code)]){ c.matches=byCode[normCode(c.pbx_code)].slice(); c.match_by='code'; }
      // Code se Equity mila — usi mobile wala MF record bhi jodo (same insaan)
      if(c.mobile && byMob[c.mobile]){
        const have=new Set(c.matches.map(x=>x.seg+'|'+x.id));
        const extra=byMob[c.mobile].filter(x=>!have.has(x.seg+'|'+x.id) && (c.match_by!=='code' || x.seg==='mf'));
        if(extra.length){ c.matches=c.matches.concat(extra); if(!c.match_by) c.match_by='mobile'; }
      }
    });
  }

  // PBX agent → CRM user (auto)
  function autoUser(agent){
    if(!agent) return '';
    if(rmMap[agent]) return rmMap[agent];          // pehle se chuna hua naam
    const users=(DB.get('users')||[]).filter(u=>u.active!==false && u.role!=='admin');
    const A=agent.toUpperCase().trim();
    const loose=s=>String(s||'').toUpperCase().replace(/[^A-Z]/g,'').replace(/OO/g,'U').replace(/EE/g,'I').replace(/(.)\1+/g,'$1');
    let u=users.find(u=>[u.name,u.username].some(n=>String(n||'').toUpperCase().trim()===A))
       || users.find(u=>[...(u.eq_dealers||[]),...(u.mf_dealers||[])].some(d=>String(d).toUpperCase().trim()===A))
       || users.find(u=>loose(u.name)===loose(A) || loose(u.username)===loose(A));
    return u ? u.name : '';
  }

  // ── PREVIEW ──────────────────────────────────────────────────────────────
  function fmtDur(s){ s=+s||0; const m=Math.floor(s/60), r=s%60; return m?`${m}m ${r}s`:`${r}s`; }
  function statusBadge(s){
    const ok=/connected/i.test(s);
    return `<span class="badge" style="background:${ok?'#d1fae5':'#fee2e2'};color:${ok?'#065f46':'#b91c1c'}">${esc(s)}</span>`;
  }

  function renderPreview(){
    const {calls,dupes,bad}=parsed;
    const matched=calls.filter(c=>c.matches.length), un=calls.filter(c=>!c.matches.length);
    const clientIds=new Set(); matched.forEach(c=>c.matches.forEach(m=>clientIds.add(m.seg+'|'+m.id)));
    const dates=[...new Set(calls.map(c=>c.date))].sort();
    const agents=[...new Set(calls.map(c=>c.agent||''))].filter(Boolean).sort();
    const users=(DB.get('users')||[]).filter(u=>u.active!==false).map(u=>u.name).sort();

    // RM summary
    const sum={};
    calls.forEach(c=>{ const a=c.agent||'—'; const s=sum[a]=sum[a]||{inc:0,out:0,con:0,miss:0,talk:0};
      if(c.dir==='Incoming') s.inc++; else s.out++;
      if(/connected/i.test(c.status)){ s.con++; s.talk+=c.dur_sec||0; } else s.miss++; });

    let h=`<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      ${chip(calls.length,'Calls in file','#132039')}
      ${chip(matched.length,'Matched','#0f7a45')}
      ${chip(un.length,'Not matched','#c0392b')}
      ${chip(clientIds.size,'Clients','#0891b2')}
      ${dupes?chip(dupes,'Duplicate rows skipped','#c2600a'):''}
      ${bad?chip(bad,'Unreadable rows','#6d28d9'):''}
    </div>
    <div style="font-size:.78rem;color:var(--gray);margin-bottom:10px">📅 ${dates.map(d=>fmtDate(d)).join(', ')}</div>`;

    h+=`<div class="form-section">👤 PBX Agent → CRM RM</div>
      <table style="font-size:.78rem;margin-bottom:12px"><thead><tr><th>PBX Agent</th><th>CRM RM</th><th>Incoming</th><th>Outgoing</th><th>Connected</th><th>Missed / Failed</th><th>Talk Time</th></tr></thead><tbody>`+
      agents.concat(sum['—']?['—']:[]).map(a=>{
        const s=sum[a]; const cu=a==='—'?'':autoUser(a);
        const sel = a==='—' ? '<i style="color:var(--gray)">agent nahi likha</i>' :
          `<select data-agent="${esc(a)}" onchange="PBX.setAgent(this)" style="padding:3px 6px;font-size:.78rem;${cu?'':'border-color:#f59e0b;background:#fff7ed'}">
             <option value="">— ${esc(a)} (as is) —</option>${users.map(n=>`<option ${n===cu?'selected':''}>${esc(n)}</option>`).join('')}</select>`;
        return `<tr><td><b>${esc(a)}</b></td><td>${sel}</td><td>${s.inc}</td><td>${s.out}</td><td>${s.con}</td><td>${s.miss}</td><td>${fmtDur(s.talk)}</td></tr>`;
      }).join('')+`</tbody></table>`;

    h+=`<div class="form-section">✅ Matched (${matched.length})</div>
      <div class="tbl-wrap"><div class="tbl-scroll" style="max-height:260px">${callTable(matched,true)}</div></div>`;
    if(un.length){
      h+=`<div class="form-section" style="margin-top:12px;color:var(--red);border-left-color:var(--red)">⚠️ Not matched (${un.length}) — ye bhi PBX archive me save hongi, bas kisi client se nahi judengi
        <a href="#" onclick="event.preventDefault();PBX.exportUnmatched()" style="float:right;font-size:.72rem;color:var(--teal)">⬇️ Excel</a></div>
        <div class="tbl-wrap"><div class="tbl-scroll" style="max-height:200px">${callTable(un,false)}</div></div>`;
    }
    document.getElementById('pbx-preview').innerHTML=h;
    document.getElementById('pbxImportGo').disabled=false;
  }
  function chip(n,l,col){ return `<div class="sq-stat-chip" style="--chip-accent:${col}"><span class="n">${n}</span><span class="l">${l}</span></div>`; }
  function callTable(list,showClient){
    return `<table><thead><tr><th>Date / Time</th><th>Agent</th><th>Dir</th><th>Number</th><th>PBX Code</th>${showClient?'<th>Client (CRM)</th><th>By</th>':''}<th>Duration</th><th>Status</th></tr></thead><tbody>`+
      list.map(c=>`<tr><td>${fmtDate(c.date)} ${esc(c.time||'')}</td><td>${esc(c.agent||'—')}</td><td>${c.dir==='Incoming'?'⬇️ In':'⬆️ Out'}</td>
        <td>${esc(c.number||'—')}</td><td>${esc(c.pbx_code||'—')}</td>
        ${showClient?`<td style="max-width:260px;white-space:normal">${c.matches.map(m=>`${esc(m.name)} <small style="color:var(--gray)">(${m.seg==='equity'?'EQ':'MF'} · ${esc(m.rm||'—')})</small>`).join('<br>')}</td><td>${c.match_by==='code'?'Code':'Mobile'}</td>`:''}
        <td>${esc(c.dur||'—')}</td><td>${statusBadge(c.status)}</td></tr>`).join('')+`</tbody></table>`;
  }
  function setAgent(sel){
    const a=sel.getAttribute('data-agent'); rmMap[a]=sel.value;
    sel.style.borderColor=sel.value?'':'#f59e0b'; sel.style.background=sel.value?'':'#fff7ed';
  }
  function exportUnmatched(){
    if(!parsed) return;
    const un=parsed.calls.filter(c=>!c.matches.length);
    dnXlsx('PBX_Unmatched_'+today()+'.xlsx','PBX Calls — Not Matched to any Client',
      [{header:'Date',width:12},{header:'Time',width:10},{header:'Agent',width:12},{header:'Direction',width:11},{header:'Number',width:16},{header:'PBX Code',width:12},{header:'Duration',width:13},{header:'Status',width:13,color:v=>dnStatusColor(v)}],
      un.map(c=>[fmtDate(c.date),c.time||'',c.agent||'',c.dir||'',c.number||'',c.pbx_code||'',c.dur||'',c.status||'']));
  }

  // ── IMPORT ───────────────────────────────────────────────────────────────
  async function doImport(){
    if(!parsed) return;
    const btn=document.getElementById('pbxImportGo');
    btn.disabled=true; btn.textContent='⏳ Importing...';
    try{
      await window.waitForFdb(8000);
      if(!window.fdb) throw new Error('Server se connection nahi hua — internet check karein');
      // RM mapping save (auto-match wale bhi, taaki agli baar same rahe)
      [...new Set(parsed.calls.map(c=>c.agent).filter(Boolean))].forEach(a=>{ if(!rmMap[a]){ const v=autoUser(a); if(v) rmMap[a]=v; else delete rmMap[a]; } });
      saveRmMap();

      const u=cur(), nowIso=new Date().toISOString();
      const entries=parsed.calls.map(c=>({
        id:'pbx_'+c.call_id, call_id:c.call_id,
        date:c.date, time:c.time||'', ts:`${c.date}T${c.time||'00:00:00'}+05:30`,
        dir:c.dir||'', number:c.number||'', mobile:c.mobile||'',
        dur:c.dur||'', dur_sec:c.dur_sec||0, status:c.status||'',
        agent:c.agent||'', by:(c.agent && rmMap[c.agent]) || c.agent || '',
        pbx_code:c.pbx_code||'', trunk:c.trunk||'',
        match_by:c.match_by||'', client_keys:c.matches.map(m=>m.seg+'|'+m.id),
        clients:c.matches.map(m=>({seg:m.seg,id:m.id,name:m.name})),
        uploaded_by:u?u.name:'', uploaded_at:nowIso
      }));
      await DB.archiveLogs(KEY, entries);

      // Last Call Date — sirf Connected, aur sirf agar naya ho
      const latest={};   // seg|id → date
      entries.forEach(e=>{ if(!/connected/i.test(e.status)) return;
        e.client_keys.forEach(k=>{ if(!latest[k] || e.date>latest[k]) latest[k]=e.date; }); });
      let updEq=[], updMf=[];
      [['equity','eq_clients',updEq],['mf','mf_clients',updMf]].forEach(([seg,key,out])=>{
        (DB.get(key)||[]).forEach(c=>{
          const d=latest[seg+'|'+c.id];
          if(d && (!c.last_call_date || String(c.last_call_date).slice(0,10)<d)) out.push({...c,last_call_date:d});
        });
      });
      if(updEq.length) await DB.setClientsBulk('eq_clients',updEq);
      if(updMf.length) await DB.setClientsBulk('mf_clients',updMf);

      closeModal('pbxModal');
      refreshAfterImport();
      toast(`✅ ${entries.length} PBX calls saved · Last Call Date updated: ${updEq.length} Equity, ${updMf.length} MF`,'success');
      try{ const pg=getCurrentPageId(); if(pg==='eq-clients') renderEqTable(); else if(pg==='mf-clients') renderMfTable(); updateBadges(); }catch(_){}
    }catch(e){
      console.log('PBX import err',e);
      toast('PBX import fail: '+(e.message||e),'error');
    }finally{ btn.disabled=false; btn.textContent='Import Calls'; }
  }

  // ── CLIENT HISTORY (Client Detail popup me) ──────────────────────────────
  async function loadHistory(id,seg,allMonths){
    const box=document.getElementById('pbxHistBox'); if(!box) return;
    box.innerHTML='<p style="color:var(--gray);font-size:.8rem">⏳ PBX calls load ho rahi hain...</p>';
    try{
      await window.waitForFdb(8000);
      const months=await DB.listLogMonths(KEY);
      const use=allMonths?months:months.slice(0,3);
      const all=[].concat(...await Promise.all(use.map(m=>DB.fetchLogMonth(KEY,m.month))));
      const k=seg+'|'+id;
      const mine=all.filter(e=>(e.client_keys||[]).includes(k)).sort((a,b)=>String(b.ts).localeCompare(String(a.ts)));
      const more = !allMonths && months.length>3;
      const con=mine.filter(e=>/connected/i.test(e.status));
      let h=`<div class="form-section">📞 PBX Calls (${mine.length})${mine.length?` <span style="font-weight:600;color:var(--gray);text-transform:none;letter-spacing:0">· ${con.length} connected · talk ${fmtDur(con.reduce((s,e)=>s+(e.dur_sec||0),0))}${allMonths?'':' · last 3 months'}</span>`:''}</div>`;
      if(!mine.length) h+=`<p style="color:var(--gray);font-size:.82rem">Is client ki koi PBX call nahi mili${allMonths?'':' (last 3 months)'}.</p>`;
      else h+=mine.slice(0,100).map(e=>`<div class="call-log-item ${seg==='equity'?'eq':'mf'}" style="padding:7px 12px">
          <div class="call-date">${fmtDate(e.date)} · ${esc((e.time||'').slice(0,5))} — ${e.dir==='Incoming'?'⬇️ Incoming':'⬆️ Outgoing'} · ${esc(e.by||e.agent||'—')}</div>
          <div class="call-status" style="margin-top:3px">${statusBadge(e.status)} <span style="font-size:.76rem;color:var(--navy)">⏱ ${esc(e.dur||'—')}</span>
            ${e.number?`<span style="font-size:.72rem;color:var(--gray)"> · ${esc(e.number)}</span>`:''}</div></div>`).join('')
        + (mine.length>100?`<p style="font-size:.75rem;color:var(--gray)">…sirf latest 100 dikhayi gayi</p>`:'');
      if(more) h+=`<button class="btn btn-outline" style="padding:5px 14px;margin-top:6px" onclick="PBX.loadHistory('${id}','${seg}',true)">📂 Saare mahine dekhein</button>`;
      box.innerHTML=h;
    }catch(e){
      box.innerHTML='<p style="color:var(--red);font-size:.8rem">PBX calls load nahi hui: '+esc(e.message||e)+'</p>';
    }
  }


  /* ═════════════════════════════════════════════════════════════════════════
     🔍 CALL VERIFICATION (16-Dec-2026)
     RM ne jo "Last Call" / call log daala, kya us din PBX me sach me us client
     ki call hui? Teen jagah dikhta hai:
       1) Equity / MF table ke "Last Call" column me icon
       2) 🔍 Call Verification report (date-wise, RM-wise, Excel export)
     Rules:
       ✅  us din client ki Connected PBX call mili
       🟠  sirf Missed / Failed attempt mila (baat nahi hui)
       ❌  us din ki PBX file upload hai, par is client ki koi call nahi
       ❔  verify nahi ho sakta — RM ne log us waqt kiya jab tak ki PBX file
           upload hi nahi hui (file aadhe din ki ho), ya log ka time pata nahi
       (khaali) us din ki PBX file upload hi nahi hui
     Call kisi bhi PBX agent se hui ho, match maana jata hai; report me agent
     ka naam dikhta hai taaki "log kisi ne kiya, call kisi aur ne ki" bhi dikhe.
     ═════════════════════════════════════════════════════════════════════════ */
  const FULL_DAY_AFTER = '18:30:00';     // isse baad tak ki file = pura din
  const monthCache = {};                 // 'YYYY-MM' → {at, idx}
  const loading = {};

  function buildIdx(entries){
    const byKey={}, byMob={}, byCode={}, cov={};
    const push=(map,k,e)=>{ (map[k]=map[k]||[]).push(e); };
    (entries||[]).forEach(e=>{
      if(!e || !e.date) return;
      (e.client_keys||[]).forEach(k=>push(byKey,k+'|'+e.date,e));
      if(e.mobile) push(byMob,e.mobile+'|'+e.date,e);
      if(e.pbx_code) push(byCode,normCode(e.pbx_code)+'|'+e.date,e);
      const t=e.time||'';
      if(t){ const c=cov[e.date]=cov[e.date]||{from:t,to:t,calls:0}; if(t<c.from)c.from=t; if(t>c.to)c.to=t; c.calls++; }
    });
    return {byKey,byMob,byCode,cov,entries:entries||[]};
  }
  async function getMonth(m, force){
    const c=monthCache[m];
    const fresh = c && (Date.now()-c.at < (m===today().slice(0,7)?120000:600000));
    if(c && fresh && !force) return c.idx;
    if(loading[m]) return loading[m];
    loading[m]=(async()=>{
      try{
        await window.waitForFdb(8000);
        const list=await DB.fetchLogMonth(KEY,m);
        monthCache[m]={at:Date.now(), idx:buildIdx(list)};
        return monthCache[m].idx;
      }catch(e){ console.log('pbx month load err',m,e); return c?c.idx:buildIdx([]); }
      finally{ delete loading[m]; }
    })();
    return loading[m];
  }
  const idxFor = date => { const c=monthCache[String(date).slice(0,7)]; return c?c.idx:null; };

  function lookupCalls(idx, seg, c, date){
    const out={}; const add=a=>(a||[]).forEach(e=>{ out[e.id]=e; });
    add(idx.byKey[seg+'|'+c.id+'|'+date]);
    [c.mobile,c.alt_mobile].forEach(m=>{ const k=mob10(m); if(k) add(idx.byMob[k+'|'+date]); });
    if(seg==='equity' && c.code) add(idx.byCode[normCode(c.code)+'|'+date]);
    return Object.values(out).sort((a,b)=>String(a.time).localeCompare(String(b.time)));
  }
  const istTime = ts => { try{ const d=new Date(ts); if(isNaN(d)) return ''; return pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds()); }catch(e){ return ''; } };
  const istDate = ts => { try{ const d=new Date(ts); if(isNaN(d)) return ''; return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); }catch(e){ return ''; } };

  // → {k:'ok'|'try'|'bad'|'late'|'none', calls:[], cov, logT}
  function verify(seg, c, date, logTs){
    date=String(date||'').slice(0,10);
    if(!date) return {k:'none',calls:[]};
    const idx=idxFor(date); if(!idx) return {k:'none',calls:[]};
    const cov=idx.cov[date]; if(!cov) return {k:'none',calls:[]};
    const calls=lookupCalls(idx,seg,c,date);
    if(calls.some(e=>/connected/i.test(e.status))) return {k:'ok',calls,cov};
    if(calls.length) return {k:'try',calls,cov};
    const logT = (logTs && istDate(logTs)===date) ? istTime(logTs) : '';
    if(logT){ if(logT>cov.to && cov.to<FULL_DAY_AFTER) return {k:'late',calls,cov,logT}; return {k:'bad',calls,cov,logT}; }
    if(cov.to<FULL_DAY_AFTER) return {k:'late',calls,cov};
    return {k:'bad',calls,cov};
  }
  const VI = {
    ok:  {ic:'✅', col:'#0f7a45', bg:'#d1fae5', lbl:'PBX me call mili'},
    try: {ic:'🟠', col:'#b45309', bg:'#fef3c7', lbl:'Sirf missed / failed attempt'},
    bad: {ic:'❌', col:'#b91c1c', bg:'#fee2e2', lbl:'PBX me koi call nahi'},
    late:{ic:'❔', col:'#64748b', bg:'#f1f5f9', lbl:'Verify nahi ho sakta'},
    none:{ic:'',   col:'#94a3b8', bg:'#f8fafc', lbl:'PBX file upload nahi'}
  };
  function verTip(v){
    const cv=v.cov?` (PBX file: ${v.cov.from.slice(0,5)}–${v.cov.to.slice(0,5)})`:'';
    if(v.k==='ok'||v.k==='try') return `${VI[v.k].lbl}${cv}\n`+v.calls.map(e=>`${(e.time||'').slice(0,5)} ${e.dir==='Incoming'?'In':'Out'} · ${e.by||e.agent||'—'} · ${e.dur||'—'} · ${e.status}`).join('\n');
    if(v.k==='bad') return `PBX me is din is client ki koi call nahi mili${cv}${v.logT?`\nRM ne log kiya: ${v.logT.slice(0,5)}`:''}\nRM ne galat update kiya ho sakta hai (ya personal mobile se call ki).`;
    if(v.k==='late') return `Verify nahi ho sakta${cv}${v.logT?`\nRM ne ${v.logT.slice(0,5)} par log kiya — PBX file us time tak ki nahi hai.`:'\nPBX file pure din ki nahi hai.'}\nPure din ki file upload karne par check hoga.`;
    return 'Is din ki PBX file upload nahi hui';
  }

  // ── 1) Table icons ──────────────────────────────────────────────────────
  function latestLogTs(){
    const m={};
    (DB.get('call_logs')||[]).forEach(l=>{ if(!l||!l.client_id) return; const k=l.client_id+'|'+l.date; if(!m[k] || String(l.ts)>String(m[k])) m[k]=l.ts; });
    return m;
  }
  function decorate(containerId, seg){
    if(!canUse()) return;
    const box=document.getElementById(containerId); if(!box) return;
    const table=box.querySelector('table'); if(!table) return;
    const ths=[...table.querySelectorAll('thead th')];
    const lc=ths.findIndex(th=>/last\s*call/i.test(th.textContent||''));
    if(lc<0) return;
    const clients={}; (DB.get(seg==='equity'?'eq_clients':'mf_clients')||[]).forEach(c=>clients[c.id]=c);
    const logs=latestLogTs(); const need=new Set();
    table.querySelectorAll('tbody tr').forEach(tr=>{
      const b=tr.querySelector('[onclick*="viewClient"]'); if(!b) return;
      const m=(b.getAttribute('onclick')||'').match(/viewClient\('([^']+)'/); if(!m) return;
      const c=clients[m[1]]; if(!c || !c.last_call_date) return;
      const d=String(c.last_call_date).slice(0,10);
      if(!idxFor(d)){ need.add(d.slice(0,7)); return; }
      const cell=tr.children[lc]; if(!cell) return;
      const old=cell.querySelector('.pbxv'); if(old) old.remove();
      const v=verify(seg,c,d,logs[c.id+'|'+d]);
      if(v.k==='none') return;
      const sp=document.createElement('span');
      sp.className='pbxv'; sp.textContent=VI[v.k].ic; sp.title=verTip(v);
      sp.style.cssText='margin-left:4px;cursor:help;font-size:.8em';
      cell.appendChild(sp);
      if(v.k==='bad'){ cell.style.background='#fee2e2'; cell.style.color='#b91c1c'; cell.style.fontWeight='700'; }
    });
    need.forEach(mo=>getMonth(mo).then(()=>decorate(containerId,seg)));
  }
  let obsStarted=false;
  function startObservers(){
    if(obsStarted) return; obsStarted=true;
    [['eq-table','equity'],['mf-table','mf']].forEach(([id,seg])=>{
      const el=document.getElementById(id); if(!el) return;
      new MutationObserver(()=>decorate(id,seg)).observe(el,{childList:true});
      decorate(id,seg);
    });
    const t=today(); const prev=(()=>{ const d=new Date(t+'T00:00:00'); d.setDate(0); return d.getFullYear()+'-'+pad(d.getMonth()+1); })();
    Promise.all([getMonth(t.slice(0,7)),getMonth(prev)]).then(()=>{ decorate('eq-table','equity'); decorate('mf-table','mf'); });
  }
  setInterval(()=>{
    if(canUse()) startObservers();
    const v=document.getElementById('pbxVerifyBtn'); if(v){ const want=canUse()?'inline-flex':'none'; if(v.style.display!==want) v.style.display=want; }
  },1500);
  function refreshAfterImport(){
    Object.keys(monthCache).forEach(k=>delete monthCache[k]);
    obsStarted ? (getMonth(today().slice(0,7),true).then(()=>{ decorate('eq-table','equity'); decorate('mf-table','mf'); })) : null;
  }

  // ── 2) 🔍 Call Verification report ───────────────────────────────────────
  let vRows=[];
  function ensureVerifyModal(){
    if(document.getElementById('pbxVerModal')) return;
    const d=document.createElement('div');
    d.className='modal-overlay'; d.id='pbxVerModal';
    d.onclick=e=>{ if(e.target===d) closeModal('pbxVerModal'); };
    d.innerHTML=`
    <div class="modal wide" style="width:min(1250px,97vw);max-width:97vw">
      <div class="modal-hdr"><h3>🔍 Call Verification — RM log vs PBX</h3><button class="modal-close" onclick="closeModal('pbxVerModal')">×</button></div>
      <div class="modal-body">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
          <label style="font-size:.8rem;font-weight:700">Date <input type="date" id="pbxv-date" onchange="PBX.runVerify()" style="padding:5px 8px;border:1px solid var(--border);border-radius:7px"></label>
          <select id="pbxv-rm" onchange="PBX.renderVerify()" style="padding:6px 8px;border:1px solid var(--border);border-radius:7px"><option value="">All RMs</option></select>
          <select id="pbxv-k" onchange="PBX.renderVerify()" style="padding:6px 8px;border:1px solid var(--border);border-radius:7px">
            <option value="">All results</option><option value="bad">❌ PBX me call nahi</option><option value="try">🟠 Sirf attempt</option><option value="ok">✅ Verified</option><option value="late">❔ Verify nahi ho sakta</option></select>
          <button class="btn btn-outline" onclick="PBX.exportVerify()">⬇️ Excel</button>
          <span id="pbxv-cov" style="font-size:.76rem;color:var(--gray);font-weight:600"></span>
        </div>
        <p style="font-size:.74rem;color:var(--gray);margin:0 0 8px">Us din RM ne jitne clients ka call log kiya (ya form me Last Call Date daali), har ek ko PBX calls se milaya jata hai — Client Code, client_id ya mobile se. ❌ = us din ki PBX file me is client ki koi call nahi.</p>
        <div id="pbxv-body"></div>
      </div>
    </div>`;
    document.body.appendChild(d);
  }
  async function openVerify(date){
    if(!canUse()){ toast('Ye report sirf Admin / Back Office ke liye hai','error'); return; }
    ensureVerifyModal();
    document.getElementById('pbxVerModal').classList.add('open');
    const inp=document.getElementById('pbxv-date');
    if(date) inp.value=date;
    if(!inp.value){
      // default: sabse naya din jiski PBX file upload hui
      document.getElementById('pbxv-body').innerHTML='<p style="color:var(--gray)">⏳ Loading...</p>';
      const idx=await getMonth(today().slice(0,7));
      let ds=Object.keys(idx.cov).sort();
      if(!ds.length){ const d=new Date(today()+'T00:00:00'); d.setDate(0); const p=await getMonth(d.getFullYear()+'-'+pad(d.getMonth()+1)); ds=Object.keys(p.cov).sort(); }
      inp.value = ds.length ? ds[ds.length-1] : today();
    }
    runVerify();
  }
  async function runVerify(){
    const date=document.getElementById('pbxv-date').value; if(!date) return;
    const body=document.getElementById('pbxv-body');
    body.innerHTML='<p style="color:var(--gray)">⏳ PBX + call logs load ho rahe hain...</p>';
    try{
      const m=date.slice(0,7);
      const idx=await getMonth(m,true);
      // RM ke call logs: live + archive (dedupe by id)
      const byId={};
      (DB.get('call_logs')||[]).forEach(l=>{ if(l&&l.date===date) byId[l.id]=l; });
      try{ (await DB.fetchLogMonth('call_logs',m)).forEach(l=>{ if(l&&l.date===date&&!byId[l.id]) byId[l.id]=l; }); }catch(_){}
      const eq={}, mf={}, ld={};
      (DB.get('eq_clients')||[]).forEach(c=>eq[c.id]=c);
      (DB.get('mf_clients')||[]).forEach(c=>mf[c.id]=c);
      (DB.get('leads')||[]).forEach(c=>ld[c.id]=c);
      // ek client ek din = ek row (us din ka aakhri log)
      const per={};
      Object.values(byId).forEach(l=>{
        const seg=l.seg==='lead'?'lead':(l.seg==='mf'?'mf':'equity');
        const k=seg+'|'+l.client_id;
        const p=per[k]=per[k]||{seg,id:l.client_id,logs:[]};
        p.logs.push(l);
      });
      // form se Last Call Date daali par call log nahi bana
      [['equity',eq],['mf',mf]].forEach(([seg,map])=>Object.values(map).forEach(c=>{
        if(String(c.last_call_date||'').slice(0,10)===date && !per[seg+'|'+c.id]) per[seg+'|'+c.id]={seg,id:c.id,logs:[],formOnly:true};
      }));
      vRows=Object.values(per).map(p=>{
        const c=(p.seg==='equity'?eq:p.seg==='mf'?mf:ld)[p.id] || {id:p.id,name:(p.logs[0]||{}).client_name||'—',mobile:''};
        p.logs.sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
        const last=p.logs[p.logs.length-1]||{};
        const v=verify(p.seg==='lead'?'lead':p.seg, c, date, last.ts);
        return {seg:p.seg, id:p.id, name:c.name||last.client_name||'—', code:c.code||'', mobile:c.mobile||'',
          rm:c.rm||last.rm||'', by:last.by||(p.formOnly?'(form edit)':''), logT:last.ts?istTime(last.ts):'',
          note:last.note||'', status:last.status||'', nLogs:p.logs.length, formOnly:!!p.formOnly, v};
      });
      const cov=idx.cov[date];
      document.getElementById('pbxv-cov').innerHTML = cov
        ? `📞 PBX file: <b>${cov.from.slice(0,5)} – ${cov.to.slice(0,5)}</b> · ${cov.calls} calls${cov.to<FULL_DAY_AFTER?' <span style="color:#b45309">(pura din nahi — baad ke logs ❔ rahenge)</span>':''}`
        : '<span style="color:#b91c1c">⚠️ Is din ki PBX file upload nahi hui — pehle 📞 PBX Calls Import karein</span>';
      // RM filter options
      const sel=document.getElementById('pbxv-rm'), keep=sel.value;
      const rms=[...new Set(vRows.map(r=>r.by).filter(Boolean))].sort();
      sel.innerHTML='<option value="">All RMs</option>'+rms.map(r=>`<option ${r===keep?'selected':''}>${esc(r)}</option>`).join('');
      renderVerify();
    }catch(e){ body.innerHTML='<p style="color:var(--red)">Load fail: '+esc(e.message||e)+'</p>'; }
  }
  function renderVerify(){
    const body=document.getElementById('pbxv-body'); if(!body) return;
    const date=document.getElementById('pbxv-date').value;
    const fr=document.getElementById('pbxv-rm').value, fk=document.getElementById('pbxv-k').value;
    const idx=idxFor(date);
    // RM summary (sab rows par, filter se pehle)
    const sum={};
    vRows.forEach(r=>{ const s=sum[r.by||'—']=sum[r.by||'—']||{n:0,ok:0,try:0,bad:0,late:0,none:0}; s.n++; s[r.v.k]++; });
    // PBX me RM ki asli calls (agent→CRM naam)
    const pbxBy={};
    (idx?idx.entries:[]).filter(e=>e.date===date).forEach(e=>{ const k=e.by||e.agent||'—'; const s=pbxBy[k]=pbxBy[k]||{t:0,c:0,talk:0}; s.t++; if(/connected/i.test(e.status)){ s.c++; s.talk+=e.dur_sec||0; } });
    const names=[...new Set([...Object.keys(sum),...Object.keys(pbxBy)])].sort();
    let h=`<div class="form-section">👤 RM-wise — ${fmtDate(date)}</div>
      <div class="tbl-wrap" style="margin-bottom:12px"><div class="tbl-scroll" style="max-height:none"><table style="font-size:.78rem"><thead><tr>
      <th>RM</th><th>CRM me log kiye</th><th>✅ Verified</th><th>🟠 Sirf attempt</th><th>❌ PBX me nahi</th><th>❔ Verify nahi</th><th>PBX calls (total / connected)</th><th>PBX talk time</th></tr></thead><tbody>`+
      names.map(n=>{ const s=sum[n]||{n:0,ok:0,try:0,bad:0,late:0}; const p=pbxBy[n]||{t:0,c:0,talk:0};
        const pct=s.n? Math.round(100*s.bad/s.n):0;
        return `<tr style="cursor:pointer" onclick="document.getElementById('pbxv-rm').value='${esc(n).replace(/'/g,"\\'")}';PBX.renderVerify()">
          <td><b>${esc(n)}</b></td><td>${s.n}</td><td style="color:#0f7a45;font-weight:700">${s.ok}</td><td style="color:#b45309">${s.try}</td>
          <td style="${s.bad?'background:#fee2e2;color:#b91c1c;font-weight:800':''}">${s.bad}${s.bad?` <small>(${pct}%)</small>`:''}</td><td style="color:#64748b">${s.late}</td>
          <td>${p.t} / ${p.c}</td><td>${fmtDur(p.talk)}</td></tr>`; }).join('')+`</tbody></table></div></div>`;
    const list=vRows.filter(r=>(!fr||r.by===fr)&&(!fk||r.v.k===fk))
      .sort((a,b)=>({bad:0,try:1,late:2,ok:3,none:4}[a.v.k]-{bad:0,try:1,late:2,ok:3,none:4}[b.v.k]) || String(a.by).localeCompare(String(b.by)));
    h+=`<div class="form-section">📋 Clients (${list.length})</div>
      <div class="tbl-wrap"><div class="tbl-scroll" style="max-height:48vh"><table style="font-size:.76rem"><thead><tr>
      <th>Result</th><th>Client</th><th>Code / Mobile</th><th>Logged by</th><th>Log time</th><th>RM ka note</th><th>PBX calls us din</th></tr></thead><tbody>`+
      (list.length? list.map(r=>{ const vi=VI[r.v.k];
        return `<tr style="background:${vi.bg}">
          <td style="white-space:nowrap;color:${vi.col};font-weight:700" title="${esc(verTip(r.v))}">${vi.ic||'—'} ${vi.lbl}</td>
          <td style="white-space:normal"><a href="#" onclick="event.preventDefault();${r.seg==='lead'?`viewLeadCalls('${r.id}')`:`viewClient('${r.id}','${r.seg}')`}" style="color:var(--navy);font-weight:700">${esc(r.name)}</a> <small style="color:var(--gray)">${r.seg==='equity'?'EQ':r.seg==='mf'?'MF':'Lead'}</small></td>
          <td>${esc(r.code||'')}${r.code&&r.mobile?'<br>':''}<small>${esc(r.mobile||'')}</small></td>
          <td>${esc(r.by||'—')}${r.nLogs>1?` <small>(${r.nLogs} logs)</small>`:''}</td>
          <td>${r.formOnly?'<small style="color:var(--gray)">form edit</small>':esc((r.logT||'').slice(0,5))}</td>
          <td style="max-width:260px;white-space:normal">${esc(r.status?r.status+' — ':'')}${esc(r.note||'')}</td>
          <td style="white-space:normal">${r.v.calls&&r.v.calls.length? r.v.calls.map(e=>`${esc((e.time||'').slice(0,5))} ${e.dir==='Incoming'?'⬇️':'⬆️'} ${esc(e.by||e.agent||'—')} · ${esc(e.dur||'')} · ${esc(e.status)}`).join('<br>') : '—'}</td></tr>`;}).join('')
      : '<tr><td colspan="7" style="text-align:center;color:var(--gray);padding:20px">Koi record nahi</td></tr>')+`</tbody></table></div></div>`;
    body.innerHTML=h;
  }
  function exportVerify(){
    const date=document.getElementById('pbxv-date').value;
    const fr=document.getElementById('pbxv-rm').value, fk=document.getElementById('pbxv-k').value;
    const list=vRows.filter(r=>(!fr||r.by===fr)&&(!fk||r.v.k===fk));
    const col=v=>/nahi/i.test(v)&&!/verify/i.test(v)?{bg:'FFFFC7CE',font:'FF9C0006'}:/attempt/i.test(v)?{bg:'FFFFEB9C',font:'FF9C6500'}:/mili/i.test(v)?{bg:'FFC6EFCE',font:'FF006100'}:null;
    dnXlsx('Call_Verification_'+date+'.xlsx','Call Verification — RM log vs PBX — '+fmtDate(date),
      [{header:'Result',width:24,color:col},{header:'Client',width:28},{header:'Segment',width:8},{header:'Code',width:11},{header:'Mobile',width:13},{header:'Logged By',width:12},{header:'Log Time',width:9},{header:'Call Status',width:12},{header:'RM Note',width:40},{header:'PBX Calls',width:50}],
      list.map(r=>[VI[r.v.k].lbl, r.name, r.seg==='equity'?'EQ':r.seg==='mf'?'MF':'Lead', r.code, r.mobile, r.by, r.formOnly?'form edit':(r.logT||'').slice(0,5), r.status, r.note,
        (r.v.calls||[]).map(e=>`${(e.time||'').slice(0,5)} ${e.dir} ${e.by||e.agent||''} ${e.dur||''} ${e.status}`).join(' | ')]));
  }

  // viewClient (dninvest-app-1.js) ko wrap karke PBX section jodte hain —
  // app-1.js me koi badlav nahi chahiye.
  function hookViewClient(){
    if(typeof window.viewClient!=='function' || window.viewClient.__pbx) return false;
    const orig=window.viewClient;
    const wrapped=function(id,seg){
      const r=orig.apply(this,arguments);
      try{
        const body=document.getElementById('viewModalBody');
        if(body && (seg==='equity'||seg==='mf')){
          const box=document.createElement('div'); box.id='pbxHistBox'; box.style.marginTop='12px';
          const anchor=document.getElementById('oldCallsBox');
          if(anchor && anchor.parentNode===body) anchor.after(box); else body.appendChild(box);
          loadHistory(id,seg,false);
        }
      }catch(e){ console.log('pbx hook err',e); }
      return r;
    };
    wrapped.__pbx=true;
    window.viewClient=wrapped;
    return true;
  }
  if(!hookViewClient()){ const t=setInterval(()=>{ if(hookViewClient()) clearInterval(t); },500); setTimeout(()=>clearInterval(t),20000); }

  return {open,handleFile,doImport,setAgent,exportUnmatched,loadHistory,
          openVerify,runVerify,renderVerify,exportVerify,_parseRow:parseRow,_verify:verify,_getMonth:getMonth,_decorate:decorate};
})();
