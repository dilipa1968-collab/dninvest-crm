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

   v4 (16-Dec-2026): SPEED + DESIGN
   • Popup turant khulta hai — blur hata diya (bhari table ke peeche blur har
     frame repaint karta tha), RM mapping login ke baad background me pehle
     se load ho jaati hai.
   • File chunte hi "Reading file…" spinner; ArrayBuffer se padhna (purane
     readAsBinaryString se kaafi tez); server ka 8 sec intezaar hata diya.
   • Preview me ek baar me max 150 rows — "Show all" se baaki.
   • Drag & drop ab sach me kaam karta hai.
   • Saara user-facing text simple English me.

   v9 (17-Dec-2026): NAYA XTEND FORMAT + DOUBLE FIX
   • Xtend CMS ki call report (Call Id, S2K Id, Mobile User/Trunk, Call
     Start Time, Call Duration (Sec) …) ab column-naam se padhi jaati hai.
     Call Id = wahi number jo broker "Matching CallIds" me deta hai.
   • Pehle ye format pehchana nahi jaata tha → har call ka naya nakli ID
     ('x…') banta tha → dobara upload par har call DOUBLE ho jaati thi.
     Ab save "upsert" hai: same call / same order = update, naya = add.
     Purana double data Admin ke popup kholte hi apne aap saaf hota hai
     (mergeCalls / mergeOrders → rewriteArchMonth).
   • POST_TRADE_PLAY = system ki trade-confirmation auto call — RM ki call
     nahi, isliye verification / Last Call Date me nahi gini jaati.
   • Nayi file me RM ka naam nahi, sirf line (TRUNK1-6). Line → RM mapping
     import ke waqt chuno (purani naam-wali calls se suggestion); na chuno
     to client ka apna RM maana jaata hai.
   • Har summary table me TOTAL line.
   ═══════════════════════════════════════════════════════════════════════════ */
window.PBX = (function(){
  const KEY = 'pbx_calls';
  const PREVIEW_ROWS = 150;
  // 16-Dec-2026 (Dilip): Megha + Anjali back office hain, unki calls mobile se
  // hoti hain — Call Verification me inhe bilkul nahi ginna.
  const VERIFY_EXCLUDE = ['MEGHA','ANJALI'];
  const isExcl = n => VERIFY_EXCLUDE.includes(String(n||'').trim().toUpperCase());
  // PBX agent ka naam alag, CRM me RM alag — same insaan (YOGENDRA = Raju)
  const DEFAULT_ALIAS = {YOGENDRA:'Raju'};
  // 16-Dec-2026: Call Verification har RM ko dikhe — par sirf APNE clients.
  // Admin / Back Office = sab RMs. Megha / Anjali (back office, mobile calls) ko nahi.
  const canSee = () => { const u=cur(); return !!u && (canUse() || !isExcl(u.name)); };
  const myRm = () => canUse() ? '' : String((cur()||{}).name||'');
  const sameRm = (a,b) => String(a||'').trim().toUpperCase()===String(b||'').trim().toUpperCase();
  let parsed = null;      // {calls:[...], dupes:n, bad:n, file:''}
  let rmMap = {};         // AGENT → CRM user name ('' = as-is)
  let rmMapLoaded = false, rmMapPromise = null;
  let pvTab = 'matched', pvAll = false;

  const esc = s => (typeof escapeHtml==='function') ? escapeHtml(String(s==null?'':s)) : String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cur = () => (typeof CU!=='undefined' ? CU : null);
  const canUse = () => { const u=cur(); return !!u && (u.role==='admin' || u.role==='backoffice' || u.backoffice_access===true); };
  const clean = v => String(v==null?'':v).replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
  const mob10 = v => { let d=String(v||'').replace(/\D/g,''); if(d.length>10) d=d.slice(-10); return d.length===10 ? d : ''; };
  const normCode = v => String(v==null?'':v).replace(/\s+/g,'').toUpperCase().replace(/^0+(?=\d)/,'');
  const nf = n => (+n||0).toLocaleString('en-IN');
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const $ = id => document.getElementById(id);
  // PBX line: "TRUNK4-06572320547" → "TRUNK4"; POST_TRADE_PLAY = system auto call
  const lineLabel = t => { t=String(t||'').trim(); if(!t) return ''; if(/post_trade/i.test(t)) return 'POST_TRADE_PLAY'; const m=t.match(/^(TRUNK\s*\d+)/i); return m ? m[1].replace(/\s+/g,'').toUpperCase() : t.toUpperCase(); };
  const isLine = a => !!a && !/^[A-Z][A-Z .]*$/.test(String(a).toUpperCase().trim());   // TRUNK4 = line, BHARAT = naam
  const lineNo = t => { const m=String(t||'').match(/-(\d{6,})/); return m?m[1]:''; };
  const realId = e => /^\d+$/.test(String((e&&e.call_id)||''));
  // post-trade auto call — flag na ho (purana upload) to bhi line se pehchano
  const isSys = e => !!(e && (e.system || /post_trade/i.test(e.trunk||'') || /post_trade/i.test(e.agent||'')));

  // ── Styles (sirf PBX popups ke liye, ek baar inject) ─────────────────────
  function ensureStyle(){
    if($('pbx-style')) return;
    const s=document.createElement('style'); s.id='pbx-style';
    s.textContent=`
#pbxModal,#pbxVerModal{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;background:rgba(15,23,42,.55)}
#pbxModal .modal,#pbxVerModal .modal{animation:none}
#pbxModal .modal-body,#pbxVerModal .modal-body{padding:16px 22px}
.pbx-intro{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:12px}
.pbx-step{display:flex;gap:10px;align-items:flex-start;background:#f8fafc;border:1px solid #e5eaf2;border-radius:12px;padding:11px 12px}
.pbx-step .ic{flex:0 0 28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:.8rem;color:#fff;background:var(--teal)}
.pbx-step .tt{font-weight:800;font-size:.84rem;color:var(--navy);margin-bottom:2px}
.pbx-step .tx{font-size:.76rem;color:#64748b;line-height:1.45}
.pbx-step .tx b{color:#334155}
.pbx-note{display:flex;gap:8px;align-items:center;font-size:.78rem;color:#065f46;background:#ecfdf5;border:1px solid #bbf7d0;border-radius:10px;padding:8px 12px;margin-bottom:14px;line-height:1.45}
.pbx-drop{border:2px dashed #cbd5e1;border-radius:14px;padding:26px 16px;text-align:center;cursor:pointer;background:#fbfdff;transition:border-color .15s,background .15s}
.pbx-drop:hover,.pbx-drop.drag{border-color:var(--teal);background:#f0fdfa}
.pbx-drop .big{width:54px;height:54px;margin:0 auto 10px;border-radius:50%;background:#e0f7fc;display:flex;align-items:center;justify-content:center;font-size:1.5rem}
.pbx-drop .t{font-weight:800;color:var(--navy);font-size:.98rem}
.pbx-drop .s{font-size:.78rem;color:#64748b;margin-top:4px}
.pbx-file{display:flex;align-items:center;gap:10px;background:#f1f5f9;border-radius:10px;padding:9px 14px;font-size:.84rem;margin-bottom:12px;color:var(--navy)}
.pbx-file a{margin-left:auto;color:var(--teal);font-weight:700;text-decoration:none;white-space:nowrap}
.pbx-load{display:flex;align-items:center;gap:12px;justify-content:center;padding:34px;color:#475569;font-size:.88rem}
.pbx-spin{width:22px;height:22px;border:3px solid #e2e8f0;border-top-color:var(--teal);border-radius:50%;animation:pbxspin .7s linear infinite}
@keyframes pbxspin{to{transform:rotate(360deg)}}
.pbx-err{background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:10px;padding:12px 14px;font-size:.84rem;margin-top:12px}
.pbx-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:10px;margin-bottom:8px}
.pbx-stat{background:#fff;border:1px solid #e5eaf2;border-left:4px solid var(--c);border-radius:10px;padding:8px 12px}
.pbx-stat .n{font-size:1.3rem;font-weight:800;color:var(--c);font-variant-numeric:tabular-nums;line-height:1.2}
.pbx-stat .l{font-size:.72rem;color:#64748b;font-weight:600}
.pbx-sub{font-size:.76rem;color:#64748b;margin-bottom:6px}
.pbx-h{font-size:.84rem;font-weight:800;color:var(--navy);margin:16px 0 6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.pbx-h small{font-weight:500;color:#64748b;font-size:.74rem}
.pbx-box{border:1px solid #e5eaf2;border-radius:10px;overflow:auto}
.pbx-tbl{width:100%;border-collapse:collapse;font-size:.79rem}
.pbx-tbl th{background:#f1f5f9;color:#334155;font-weight:700;text-align:left;padding:8px 10px;white-space:nowrap}
.pbx-box.scroll .pbx-tbl thead th{position:sticky;top:0;z-index:1}
.pbx-tbl tfoot td{background:#eef2f7;font-weight:800;color:var(--navy);border-top:2px solid #cbd5e1;padding:8px 10px}
.pbx-info{display:flex;gap:8px;align-items:center;font-size:.8rem;color:#1e3a8a;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:8px 12px;margin:8px 0}
.pbx-sys{background:#f1f5f9;color:#64748b}
.pbx-tbl td{padding:7px 10px;border-top:1px solid #eef2f7;vertical-align:top;text-transform:none}
.pbx-sel,.pbx-sel option{text-transform:none}
.pbx-tbl tbody tr:hover td{background:#f8fbff}
.pbx-tbl .num{text-align:right;font-variant-numeric:tabular-nums}
.pbx-tabs{display:flex;gap:6px;margin:16px 0 8px;flex-wrap:wrap;align-items:center}
.pbx-tab{border:1px solid #e2e8f0;background:#fff;border-radius:20px;padding:6px 14px;font-size:.8rem;font-weight:700;color:#475569;cursor:pointer}
.pbx-tab.on{background:var(--navy);color:#fff;border-color:var(--navy)}
.pbx-tab.red.on{background:#b91c1c;border-color:#b91c1c}
.pbx-tabs .sp{margin-left:auto}
.pbx-link{background:none;border:none;color:var(--teal);font-weight:700;cursor:pointer;font-size:.78rem;padding:4px 6px}
.pbx-pill{display:inline-block;border-radius:20px;padding:2px 9px;font-size:.72rem;font-weight:700;white-space:nowrap}
.pbx-ok{background:#d1fae5;color:#065f46}.pbx-no{background:#fee2e2;color:#b91c1c}
.pbx-tag{display:inline-block;border-radius:6px;padding:1px 6px;font-size:.68rem;font-weight:700;background:#eef2f7;color:#475569;margin-left:4px}
.pbx-more{text-align:center;padding:10px;font-size:.78rem;color:#64748b;border-top:1px solid #eef2f7}
.pbx-sel{padding:5px 8px;border:1px solid #cbd5e1;border-radius:7px;font-size:.79rem;max-width:220px}
.pbx-sel.warn{border-color:#f59e0b;background:#fff7ed}
.pbx-toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px}
.pbx-toolbar label{font-size:.8rem;font-weight:700;color:var(--navy);display:flex;gap:6px;align-items:center}
.pbx-toolbar input,.pbx-toolbar select{padding:6px 9px;border:1px solid #cbd5e1;border-radius:8px;font-size:.8rem;background:#fff}
.pbx-legend{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;font-size:.74rem}
.pbx-legend span{border-radius:20px;padding:3px 10px;font-weight:700}
.pbx-cov{font-size:.8rem;padding:8px 12px;border-radius:10px;margin-bottom:6px;background:#f1f5f9;color:#334155}
.pbx-cov.warn{background:#fef2f2;color:#b91c1c}
.pbx-empty{text-align:center;color:#64748b;padding:22px;font-size:.82rem}
.pbx-hist{border:1px solid #e5eaf2;border-radius:10px;padding:8px 12px;margin-bottom:6px;background:#fff}
.pbx-hist .top{font-size:.8rem;font-weight:700;color:var(--navy)}
.pbx-hist .bot{font-size:.76rem;color:#64748b;margin-top:3px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
@media(max-width:760px){.pbx-intro{grid-template-columns:1fr}}
`;
    document.head.appendChild(s);
  }

  // ── Button visibility + RM-map prefetch (ek hi timer) ────────────────────
  let obsStarted=false;
  setInterval(()=>{
    const ok=canUse(), see=canSee();
    [['pbxImportBtn',ok],['pbxVerifyBtn',see]].forEach(([id,v])=>{ const b=$(id), want=v?'inline-flex':'none'; if(b && b.style.display!==want) b.style.display=want; });
    if(see){ startObservers(); if(!rmMapLoaded && !rmMapPromise) loadRmMap(); }
  }, 1500);

  // ── Import popup ─────────────────────────────────────────────────────────
  function ensureModal(){
    ensureStyle();
    if($('pbxModal')) return;
    const d=document.createElement('div');
    d.className='modal-overlay'; d.id='pbxModal';
    d.onclick=e=>{ if(e.target===d) closeModal('pbxModal'); };
    d.innerHTML=`
    <div class="modal wide" style="width:min(1100px,96vw);max-width:96vw">
      <div class="modal-hdr"><h3>📞 Import PBX Calls</h3><button class="modal-close" onclick="closeModal('pbxModal')">×</button></div>
      <div class="modal-body">
        <div id="pbx-start">
          <div class="pbx-intro">
            <div class="pbx-step"><div class="ic">1</div><div><div class="tt">Upload the call report</div><div class="tx">Excel from the office PBX. A copy-pasted sheet also works — columns are detected automatically.</div></div></div>
            <div class="pbx-step"><div class="ic">2</div><div><div class="tt">Calls are linked to clients</div><div class="tx">First by <b>Client Code</b>. If there is no code, by <b>mobile number</b> (Equity and MF).</div></div></div>
            <div class="pbx-step"><div class="ic">3</div><div><div class="tt">Last Call Date is updated</div><div class="tx">Only for <b>connected</b> calls, and only if the PBX date is newer.</div></div></div>
          </div>
          <div class="pbx-note">🛡️ <span>Remarks, Next Call and Follow-up status are <b>never changed</b>. Uploading the same file again is safe — no duplicates are created.</span></div>
          <div class="pbx-drop" id="pbx-drop">
            <div class="big">📂</div>
            <div class="t">Drop the PBX call report here</div>
            <div class="s">or click to choose a file &nbsp;·&nbsp; .xlsx, .xls, .csv</div>
          </div>
        </div>
        <input type="file" id="pbx-file" accept=".xlsx,.xls,.csv" style="display:none" onchange="PBX.handleFile(this)">
        <div id="pbx-preview"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" onclick="closeModal('pbxModal')">Cancel</button>
        <button class="btn btn-teal" id="pbxImportGo" onclick="PBX.doImport()" disabled>Import Calls</button>
      </div>
    </div>`;
    document.body.appendChild(d);
    const z=$('pbx-drop');
    z.onclick=()=>$('pbx-file').click();
    z.ondragover=e=>{ e.preventDefault(); z.classList.add('drag'); };
    z.ondragleave=()=>z.classList.remove('drag');
    z.ondrop=e=>{ e.preventDefault(); z.classList.remove('drag'); const f=e.dataTransfer && e.dataTransfer.files[0]; if(f) processFile(f); };
  }

  function loadRmMap(){
    if(rmMapLoaded) return Promise.resolve();
    if(rmMapPromise) return rmMapPromise;
    rmMapPromise=(async()=>{
      try{
        await window.waitForFdb(8000);
        if(window.fdb){
          const doc = await fdb.collection('crm_data').doc('pbx_settings').get();
          rmMap = (doc.exists && doc.data() && doc.data().data && doc.data().data.rmMap) ? doc.data().data.rmMap : {};
          rmMapLoaded = true;
        }
      }catch(e){ console.log('pbx_settings load err',e); }
      finally{ rmMapPromise=null; }
    })();
    return rmMapPromise;
  }
  async function saveRmMap(){
    try{ if(window.fdb) await fdb.collection('crm_data').doc('pbx_settings').set({data:{rmMap}, updated:new Date().toISOString()},{merge:true}); }
    catch(e){ console.log('pbx_settings save err',e); }
  }

  function resetModal(){
    parsed=null; pvTab='matched'; pvAll=false;
    $('pbx-start').style.display='';
    $('pbx-preview').innerHTML='';
    const go=$('pbxImportGo'); go.disabled=true; go.textContent='Import Calls';
    $('pbx-file').value='';
  }
  function open(){
    if(!canUse()){ toast('PBX import is only for Admin / Back Office','error'); return; }
    ensureModal();
    resetModal();
    $('pbxModal').classList.add('open');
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

  // ── Xtend CMS call report (header-based) ─────────────────────────────────
  // Call Id | Data Type | Mobile User/Trunk | S2K Id | RM Id | Trunk/Ext | Tag |
  // Sub Tag | Call Type | Caller No. | Called No. | Call Status | Call Start Time |
  // Call End time | Call Duration | Call Duration (Sec) | Wave File | ...
  function headerMap(row){ const h=row.map(x=>clean(x).toLowerCase()); const col={}; h.forEach((x,j)=>{ if(x && col[x]==null) col[x]=j; }); return {h,col}; }
  function findHeader(rows, test){ for(let i=0;i<Math.min(rows.length,20);i++){ const m=headerMap(rows[i]); if(test(m.h)) return {i, col:m.col}; } return null; }
  const isXtendHdr = h => h.includes('call id') && h.some(x=>/^call start/.test(x));
  const isOrderHdr = h => h.includes('order id') && h.some(x=>/s2k/.test(x));
  function getter(col){ return (r,n)=>{ if(col[n]!=null) return r[col[n]]; for(const k in col) if(k.startsWith(n)) return r[col[k]]; return ''; }; }
  function parseDT(raw){
    if(raw instanceof Date && !isNaN(raw)) return fromDateObj(raw);
    const m=clean(raw).match(RX_DT); if(!m) return null;
    return {date:`${m[3]}-${pad(m[2])}-${pad(m[1])}`, time:`${pad(m[4])}:${m[5]}:${m[6]||'00'}`};
  }
  function parseXtend(rows, hd){
    const g=getter(hd.col); const out=[]; let bad=0;
    for(let i=hd.i+1;i<rows.length;i++){
      const r=rows[i]; const id=clean(g(r,'call id'));
      if(!/^\d+$/.test(id)){ if(r.filter(x=>clean(x)).length>=5) bad++; continue; }
      const dt=parseDT(g(r,'call start time')); if(!dt){ bad++; continue; }
      const dir=/^in/i.test(clean(g(r,'call type'))) ? 'Incoming' : 'Outgoing';
      const num=clean(dir==='Incoming' ? g(r,'caller no') : g(r,'called no')).replace(/\D/g,'');
      const trunk=clean(g(r,'mobile user/trunk')) || clean(g(r,'trunk/ext'));
      const sys=/post_trade/i.test(trunk) || /post_trade/i.test(clean(g(r,'dial api type')));
      const durS=+clean(g(r,'call duration (sec)'))||0;
      const st=clean(g(r,'call status')) || (durS>0?'Connected':'Unknown');
      out.push({call_id:id, date:dt.date, time:dt.time, dir, number:num, mobile:mob10(num),
        dur:clean(g(r,'call duration'))||(durS+' sec'), dur_sec:durS, status:st,
        agent: sys ? '' : lineLabel(trunk), trunk, pbx_code:clean(g(r,'s2k id')).replace(/[\[\]]/g,''),
        system: sys ? 'post_trade' : ''});
    }
    return {calls:out, bad};
  }

  function showError(msg){
    $('pbx-start').style.display='';
    $('pbx-preview').innerHTML=`<div class="pbx-err">❌ ${msg}</div>`;
    $('pbxImportGo').disabled=true;
  }

  function handleFile(input){ const f=input.files[0]; if(f) processFile(f); }

  function processFile(file){
    if(typeof XLSX==='undefined'){ toast('Excel reader is still loading — please try again in 2 seconds','error'); return; }
    parsed=null; pvTab='matched'; pvAll=false;
    Object.keys(chosen).forEach(k=>delete chosen[k]);
    $('pbxImportGo').disabled=true;
    $('pbx-start').style.display='none';
    $('pbx-preview').innerHTML=`<div class="pbx-load"><div class="pbx-spin"></div> Reading <b>${esc(file.name)}</b>…</div>`;
    const reader=new FileReader();
    reader.onerror=()=>showError('Could not open this file. Please try again.');
    reader.onload=async e=>{
      await sleep(20);                              // spinner ko paint hone do
      try{
        // CSV: raw (string) rakho — warna SheetJS 01/12 jaisi date ko US-style (MM/DD) samajh leta hai
        const isCsv=/\.csv$/i.test(file.name);
        const wb=XLSX.read(new Uint8Array(e.target.result),{type:'array',cellDates:true,raw:isCsv});
        const byId={}; let dupes=0, bad=0, isOrders=false;
        wb.SheetNames.forEach(sn=>{
          const rows=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:'',raw:true});
          if(findHeader(rows,isOrderHdr)){ isOrders=true; return; }
          const xh=findHeader(rows,isXtendHdr);
          if(xh){
            const px=parseXtend(rows,xh); bad+=px.bad;
            px.calls.forEach(c=>{ if(byId[c.call_id]) dupes++; else byId[c.call_id]=c; });
            return;
          }
          rows.forEach(r=>{
            let ne=0; for(const x of r){ if(x instanceof Date || clean(x)!=='') ne++; }
            if(ne<3) return;
            const c=parseRow(r);
            if(!c){ if(ne>=5 && r.some(x=>/\d/.test(String(x)))) bad++; return; }   // header row (no digits) ko 'unreadable' mat gino
            if(byId[c.call_id]) { dupes++; return; }
            byId[c.call_id]=c;
          });
        });
        const calls=Object.values(byId).sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
        if(!calls.length){
          showError(isOrders ? 'This is the broker’s <b>order-call file</b>, not the call report. Please upload it in <b>🔍 Call Verification → 📑 Orders vs PBX calls</b>.'
                             : 'No calls were found in this file. Is this the PBX call report?');
          return;
        }
        // RM mapping — max 1.5 sec intezaar (aam taur par login ke baad pehle se loaded)
        if(!rmMapLoaded) await Promise.race([loadRmMap(), sleep(1500)]);
        $('pbx-preview').innerHTML=`<div class="pbx-load"><div class="pbx-spin"></div> Checking which calls are already saved…</div>`;
        const saved=await Promise.race([checkExisting(calls), sleep(6000).then(()=>-1)]);
        matchAll(calls);
        parsed={calls,dupes,bad,file:file.name,saved};
        renderPreview();
      }catch(err){
        console.log(err);
        showError('Could not read the file: '+esc(err.message||err));
      }
    };
    reader.readAsArrayBuffer(file);
  }

  // ── DEDUPE / MERGE ───────────────────────────────────────────────────────
  // Ek hi call do baar aa sakti hai: (a) same Call Id, (b) purane upload me
  // Call Id pehchana nahi gaya tha ('x…' nakli ID) — tab same din + same
  // start time + same duration (aur mobile / client match) = same call.
  const isJunkCall = e => !realId(e) && !e.agent && !e.trunk && !(+e.dur_sec>0)
                          && !/connected|missed|fail|busy|answer|abandon/i.test(e.status||'');
  const tKey = e => e.date+'|'+(e.time||'')+'|'+(+e.dur_sec||0);
  function sameCall(a,b){
    if(realId(a) && realId(b)) return false;              // dono asli ID — ID hi faisla karega
    if(a.mobile && b.mobile && a.mobile===b.mobile) return true;
    const ka=new Set(a.client_keys||[]); if((b.client_keys||[]).some(k=>ka.has(k))) return true;
    return !a.mobile || !b.mobile;
  }
  function mergeCallInto(ex,e,byId,byCid){
    if(!realId(ex) && realId(e)){ ex.id=e.id; ex.call_id=e.call_id; byId[ex.id]=ex; byCid[ex.call_id]=ex; }
    const nameLike=a=>!!a && !isLine(a);
    if(nameLike(e.agent) && !nameLike(ex.agent)){ if(isLine(ex.agent) && !ex.line) ex.line=ex.agent; ex.agent=e.agent; if(e.by) ex.by=e.by; }
    else if(isLine(e.agent) && nameLike(ex.agent) && !ex.line) ex.line=e.agent;
    ['pbx_code','trunk','mobile','number','dir','dur','status','system','match_by','line'].forEach(k=>{ if((ex[k]==null||ex[k]==='') && e[k]) ex[k]=e[k]; });
    if(!(+ex.dur_sec) && +e.dur_sec) ex.dur_sec=e.dur_sec;
    if(!ex.by && e.by) ex.by=e.by;
    const ks=new Set(ex.client_keys||[]); (e.client_keys||[]).forEach(k=>ks.add(k)); ex.client_keys=[...ks];
    const cs={}; (ex.clients||[]).concat(e.clients||[]).forEach(c=>{ if(c) cs[c.seg+'|'+c.id]=c; }); ex.clients=Object.values(cs);
  }
  function mergeCalls(list){
    const out=[], byId={}, byCid={}, byT={}; let removed=0;
    (list||[]).forEach(e=>{
      if(!e || !e.id || !e.date || isJunkCall(e)){ removed++; return; }
      const ex=byId[e.id] || (realId(e) && byCid[e.call_id]) || (byT[tKey(e)]||[]).find(x=>sameCall(x,e));
      if(ex){ removed++; mergeCallInto(ex,e,byId,byCid); return; }
      const c={...e}; out.push(c); byId[c.id]=c; if(realId(c)) byCid[c.call_id]=c; (byT[tKey(c)]=byT[tKey(c)]||[]).push(c);
    });
    out.removed=removed;
    return out;
  }
  // Orders: same Order Id + din + time = same order (exchange naam pe depend nahi)
  function mergeOrders(list){
    const out=[], by={}; let removed=0;
    (list||[]).forEach(o=>{
      if(!o || !o.order_id){ removed++; return; }
      const k=o.order_id+'|'+o.date+'|'+o.time, ex=by[k];
      if(ex){ removed++; const id=ex.id; Object.assign(ex,o); ex.id=id; return; }   // naya upload jeetega (broker status update)
      const c={...o}; by[k]=c; out.push(c);
    });
    out.removed=removed;
    return out;
  }

  // Firestore archive ka ek mahina poora dobara likho (DB.archiveLogs sirf
  // jodta hai, update / dedupe nahi kar sakta). Same doc layout:
  //   crm_data/logarch_<key>_<YYYY-MM>_p1..pN + logarch_<key>_index
  const ARCH_LIMIT = 780000;
  const jsonBytes = v => { try{ return new TextEncoder().encode(JSON.stringify(v)).length; }catch(e){ return JSON.stringify(v).length*2; } };
  async function rewriteArchMonth(key, month, transform){
    await window.waitForFdb(8000);
    if(!window.fdb) throw new Error('Could not connect to the server — please check the internet');
    const idxRef=fdb.collection('crm_data').doc('logarch_'+key+'_index');
    const partRef=p=>fdb.collection('crm_data').doc('logarch_'+key+'_'+month+'_p'+p);
    let res={before:0, after:0, written:false};
    await fdb.runTransaction(async tx=>{
      const idxDoc=await tx.get(idxRef);
      const idx=(idxDoc.exists && idxDoc.data() && idxDoc.data().data) ? idxDoc.data().data : {};
      const months={...(idx.months||{})};
      const parts=(months[month]||{}).parts||0;
      const all=[];
      for(let p=1;p<=parts;p++){ const d=await tx.get(partRef(p)); if(d.exists && d.data() && Array.isArray(d.data().data)) all.push(...d.data().data); }
      const list=transform(all);
      res={before:all.length, after:list.length, written:false};
      if(list===null || list.skip) return;                       // kuch badalna nahi
      const packs=[]; let arr=[], size=2;
      list.forEach(e=>{ const sz=jsonBytes(e)+1; if(arr.length && size+sz>ARCH_LIMIT){ packs.push(arr); arr=[]; size=2; } arr.push(e); size+=sz; });
      packs.push(arr);
      const now=new Date().toISOString();
      packs.forEach((a,i)=>tx.set(partRef(i+1), {data:DB._clean(a), month, part:i+1, count:a.length, updated:now}));
      for(let p=packs.length+1;p<=parts;p++) tx.set(partRef(p), {data:[], month, part:p, count:0, updated:now});   // purane extra parts khaali
      months[month]={parts:packs.length, count:list.length};
      tx.set(idxRef, {data:{...idx, months}, updated:now});
      res.written=true;
    });
    try{ delete DB._archCache[key+'|'+month]; delete DB._archCache[key+'|__idx']; }catch(_){}
    dropArch(key);
    return res;
  }
  // Naye entries jodo / purane update karo — mahine-wise, ek transaction me
  async function upsertArch(key, entries, mergeFn){
    const byM={}; entries.forEach(e=>{ (byM[e.date.slice(0,7)]=byM[e.date.slice(0,7)]||[]).push(e); });
    let added=0, updated=0;
    for(const m of Object.keys(byM).sort()){
      const r=await rewriteArchMonth(key, m, all=>mergeFn(all.concat(byM[m])));
      added += Math.max(0, r.after-r.before);
      updated += byM[m].length - Math.max(0, r.after-r.before);
    }
    return {added, updated};
  }
  // Purana double data saaf karo (Admin / Back Office — popup khulte hi, ek baar per session per mahina)
  const cleaned={};
  async function autoCleanMonth(m){
    if(!canUse() || cleaned[m]) return null;
    cleaned[m]=true;
    try{
      const rc=await rewriteArchMonth(KEY, m, all=>{ const x=mergeCalls(all); if(!x.removed) x.skip=true; return x; });
      const ro=await rewriteArchMonth(OKEY, m, all=>{ const x=mergeOrders(all); if(!x.removed) x.skip=true; return x; });
      const nc=rc.written?rc.before-rc.after:0, no=ro.written?ro.before-ro.after:0;
      if(nc||no){
        toast(`🧹 Cleaned up saved data for ${m}: removed ${nf(nc)} duplicate call(s) and ${nf(no)} duplicate order(s).`,'success');
        Object.keys(monthCache).forEach(k=>delete monthCache[k]);
        return true;
      }
    }catch(e){ console.log('pbx auto-clean err',m,e); cleaned[m]=false; }
    return false;
  }

  // Upload se pehle: kitni calls pehle se saved hain + line→RM suggestion
  // (jis call ka purane naam-wale format me agent pata hai, usi Call Id se)
  let lineHint={};
  async function checkExisting(calls){
    try{
      const months=[...new Set(calls.map(c=>c.date.slice(0,7)))];
      const lists=await Promise.all(months.map(m=>loadArch(KEY,m).catch(()=>[])));
      const ex=mergeCalls([].concat(...lists));
      const byCid={}, byT={};
      ex.forEach(e=>{ if(realId(e)) byCid[e.call_id]=e; (byT[tKey(e)]=byT[tKey(e)]||[]).push(e); });
      let saved=0; const votes={};
      calls.forEach(c=>{
        const e=byCid[c.call_id] || (byT[tKey(c)]||[]).find(x=>!realId(x));
        if(!e) return;
        saved++;
        if(c.agent && isLine(c.agent) && e.agent && !isLine(e.agent)){
          const n=agentName(e); if(n && n!=='—'){ const v=votes[c.agent]=votes[c.agent]||{}; v[n]=(v[n]||0)+1; }
        }
      });
      lineHint={};
      Object.keys(votes).forEach(line=>{
        const v=votes[line], tot=Object.values(v).reduce((a,b)=>a+b,0);
        const best=Object.keys(v).sort((a,b)=>v[b]-v[a])[0];
        const users=(DB.get('users')||[]).map(u=>u.name);
        if(tot>=3 && v[best]/tot>=0.6 && users.includes(best)) lineHint[line]={name:best, pct:Math.round(100*v[best]/tot), n:tot};
      });
      return saved;
    }catch(e){ console.log('pbx checkExisting err',e); return -1; }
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
    if(DEFAULT_ALIAS[agent.toUpperCase().trim()]) return DEFAULT_ALIAS[agent.toUpperCase().trim()];
    if(isLine(agent)) return lineHint[agent] ? lineHint[agent].name : '';   // line (TRUNK4) — sirf purani calls se suggestion
    const users=(DB.get('users')||[]).filter(u=>u.active!==false && u.role!=='admin');
    const A=agent.toUpperCase().trim();
    const loose=s=>String(s||'').toUpperCase().replace(/[^A-Z]/g,'').replace(/OO/g,'U').replace(/EE/g,'I').replace(/(.)\1+/g,'$1');
    let u=users.find(u=>[u.name,u.username].some(n=>String(n||'').toUpperCase().trim()===A))
       || users.find(u=>[...(u.eq_dealers||[]),...(u.mf_dealers||[])].some(d=>String(d).toUpperCase().trim()===A))
       || users.find(u=>loose(u.name)===loose(A) || loose(u.username)===loose(A));
    return u ? u.name : '';
  }

  // ── PREVIEW ──────────────────────────────────────────────────────────────
  function fmtDur(s){ s=+s||0; const h=Math.floor(s/3600), m=Math.floor((s%3600)/60), r=s%60; return h?`${h}h ${m}m`:m?`${m}m ${r}s`:`${r}s`; }
  function statusBadge(s){
    const ok=/connected/i.test(s) && !/not connected/i.test(s);
    return `<span class="pbx-pill ${ok?'pbx-ok':'pbx-no'}">${esc(s)}</span>`;
  }
  const stat=(n,l,col)=>`<div class="pbx-stat" style="--c:${col}"><div class="n">${nf(n)}</div><div class="l">${l}</div></div>`;

  const isConS = st => /connected/i.test(st||'') && !/not connected/i.test(st||'');
  function renderPreview(){
    const {calls,dupes,bad,file,saved}=parsed;
    const sys=calls.filter(c=>c.system), real=calls.filter(c=>!c.system);
    const matched=real.filter(c=>c.matches.length), un=real.filter(c=>!c.matches.length);
    const clientIds=new Set(); matched.forEach(c=>c.matches.forEach(m=>clientIds.add(m.seg+'|'+m.id)));
    const dates=[...new Set(calls.map(c=>c.date))].sort();
    const users=(DB.get('users')||[]).filter(u=>u.active!==false).map(u=>u.name).sort();
    const connected=real.filter(c=>isConS(c.status)).length;

    // agent / line summary
    const sum={};
    calls.forEach(c=>{ const a=c.system?'§SYS':(c.agent||'—'); const s=sum[a]=sum[a]||{inc:0,out:0,con:0,miss:0,talk:0,trunk:c.trunk||''};
      if(c.dir==='Incoming') s.inc++; else s.out++;
      if(isConS(c.status)){ s.con++; s.talk+=c.dur_sec||0; } else s.miss++; });
    const keys=Object.keys(sum).filter(a=>a!=='§SYS'&&a!=='—').sort().concat(sum['—']?['—']:[]);
    const anyLine=keys.some(a=>isLine(a)&&a!=='§SYS');
    const T={inc:0,out:0,con:0,miss:0,talk:0}; keys.filter(a=>a!=='§SYS').forEach(a=>{ const s=sum[a]; ['inc','out','con','miss','talk'].forEach(k=>T[k]+=s[k]); });
    const sysRow = sum['§SYS'];

    const dateTxt = dates.length>4 ? `${fmtDate(dates[0])} to ${fmtDate(dates[dates.length-1])} (${dates.length} days)` : dates.map(d=>fmtDate(d)).join(', ');
    let h=`<div class="pbx-file">📄 <b>${esc(file||'File')}</b> <span style="color:#64748b">· ${dateTxt}</span>
        <a href="#" onclick="event.preventDefault();PBX._pick()">Choose another file</a></div>
      <div class="pbx-stats">
        ${stat(calls.length,'Calls in file','#0f1f3d')}
        ${stat(connected,'Connected (RM calls)','#0f7a45')}
        ${stat(matched.length,'Linked to a client','#0891b2')}
        ${stat(un.length,'Not linked','#c0392b')}
        ${stat(clientIds.size,'Clients','#6d28d9')}
        ${sys.length?stat(sys.length,'🤖 Post-trade auto calls','#64748b'):''}
      </div>`;
    if(saved>0) h+=`<div class="pbx-info">ℹ️ <span><b>${nf(saved)}</b> of these ${nf(calls.length)} calls are already saved — they will be <b>updated</b>, not added again. ${nf(calls.length-saved)} new.</span></div>`;
    if(sys.length) h+=`<div class="pbx-sub">🤖 Post-trade auto calls are the system’s trade-confirmation calls. They are saved in the history but <b>not counted</b> as RM calls.</div>`;
    if(dupes||bad) h+=`<div class="pbx-sub">${dupes?`${nf(dupes)} duplicate row(s) in the file skipped. `:''}${bad?`${nf(bad)} row(s) could not be read.`:''}</div>`;

    // Agent / line → RM mapping
    h+=`<div class="pbx-h">👤 ${anyLine?'PBX line':'PBX agent'} → CRM RM <small>${anyLine?'This file has phone lines, not names. Pick the RM who uses each line, or keep “Client’s RM” to count each call under the client’s own RM.':'Check the RM for each PBX agent.'} Orange = not matched automatically.</small></div>
      <div class="pbx-box"><table class="pbx-tbl"><thead><tr><th>${anyLine?'PBX line':'PBX agent'}</th><th>CRM RM</th><th class="num">Incoming</th><th class="num">Outgoing</th><th class="num">Connected</th><th class="num">Missed / failed</th><th class="num">Talk time</th></tr></thead><tbody>`+
      keys.map(a=>{
        const s=sum[a];
        let label, sel;
        if(a==='§SYS'){ label='🤖 Post-trade auto calls'; sel='<i style="color:#64748b">System — not counted</i>'; }
        else if(a==='—'){ label='No agent name'; sel='<i style="color:#64748b">Client’s RM</i>'; }
        else {
          const cu=autoUser(a), ln=isLine(a), hint=ln&&lineHint[a]&&lineHint[a].name===cu;
          label = ln ? `Line ${esc(a)}${lineNo(s.trunk)?` <small style="color:#64748b;font-weight:500">${esc(lineNo(s.trunk))}</small>`:''}` : esc(a);
          sel=`<select class="pbx-sel ${cu?'':'warn'}" data-agent="${esc(a)}" onchange="PBX.setAgent(this)">
             <option value="">${ln?'Client’s RM (auto)':`Keep as “${esc(a)}”`}</option>${users.map(n=>`<option ${n===cu?'selected':''}>${esc(n)}</option>`).join('')}</select>${hint?`<div style="font-size:.7rem;color:#0f7a45;margin-top:2px">✓ suggested from ${nf(lineHint[a].n)} earlier calls (${lineHint[a].pct}% match)</div>`:''}`;
        }
        return `<tr${a==='§SYS'?' class="pbx-sys"':''}><td><b>${label}</b></td><td style="min-width:300px">${sel}</td><td class="num">${nf(s.inc)}</td><td class="num">${nf(s.out)}</td><td class="num" style="color:#0f7a45;font-weight:700">${nf(s.con)}</td><td class="num">${nf(s.miss)}</td><td class="num">${fmtDur(s.talk)}</td></tr>`;
      }).join('')+`</tbody><tfoot><tr><td>TOTAL (RM calls)</td><td></td><td class="num">${nf(T.inc)}</td><td class="num">${nf(T.out)}</td><td class="num">${nf(T.con)}</td><td class="num">${nf(T.miss)}</td><td class="num">${fmtDur(T.talk)}</td></tr>${sysRow?`<tr class="pbx-sys"><td style="font-weight:600;color:#64748b;background:#f8fafc;border-top:1px solid #e2e8f0">🤖 Post-trade auto calls</td><td style="font-weight:500;color:#64748b;background:#f8fafc;border-top:1px solid #e2e8f0"><i>System — not counted</i></td>${['inc','out','con','miss'].map(k=>`<td class="num" style="font-weight:600;color:#64748b;background:#f8fafc;border-top:1px solid #e2e8f0">${nf(sysRow[k])}</td>`).join('')}<td class="num" style="font-weight:600;color:#64748b;background:#f8fafc;border-top:1px solid #e2e8f0">${fmtDur(sysRow.talk)}</td></tr>`:''}</tfoot></table></div>
      <div id="pbx-list"></div>`;
    $('pbx-preview').innerHTML=h;
    renderList();
    const go=$('pbxImportGo'); go.disabled=false; go.textContent=`Import ${nf(calls.length)} Calls`;
  }

  function renderList(){
    if(!parsed) return;
    const box=$('pbx-list'); if(!box) return;
    const matched=parsed.calls.filter(c=>c.matches.length), un=parsed.calls.filter(c=>!c.matches.length && !c.system);
    const showM = pvTab==='matched';
    const list = showM ? matched : un;
    const rows = pvAll ? list : list.slice(0,PREVIEW_ROWS);
    let h=`<div class="pbx-tabs">
        <button class="pbx-tab ${showM?'on':''}" onclick="PBX._tab('matched')">✅ Linked (${nf(matched.length)})</button>
        <button class="pbx-tab red ${!showM?'on':''}" onclick="PBX._tab('un')">⚠️ Not linked (${nf(un.length)})</button>
        ${(!showM && un.length)?`<button class="pbx-link sp" onclick="PBX.exportUnmatched()">⬇️ Download not-linked list</button>`:''}
      </div>`;
    if(!showM && un.length) h+=`<div class="pbx-sub">These calls are still saved in the PBX history — they are just not linked to any client.</div>`;
    h+=`<div class="pbx-box scroll" style="max-height:340px">${list.length?callTable(rows,showM):`<div class="pbx-empty">${showM?'No calls could be linked to a client.':'All calls are linked to a client. 👍'}</div>`}
      ${(!pvAll && list.length>PREVIEW_ROWS)?`<div class="pbx-more">Showing ${PREVIEW_ROWS} of ${nf(list.length)} · <button class="pbx-link" onclick="PBX._all()">Show all</button></div>`:''}</div>`;
    box.innerHTML=h;
  }
  function callTable(list,showClient){
    return `<table class="pbx-tbl"><thead><tr><th>Date / Time</th><th>Agent</th><th>Type</th><th>Number</th><th>PBX code</th>${showClient?'<th>Client in CRM</th><th>Linked by</th>':''}<th>Duration</th><th>Status</th></tr></thead><tbody>`+
      list.map(c=>`<tr><td style="white-space:nowrap">${fmtDate(c.date)} <span style="color:#64748b">${esc((c.time||'').slice(0,5))}</span></td><td>${c.system?'<span class="pbx-tag">🤖 Post-trade</span>':esc(c.agent||'—')}</td><td style="white-space:nowrap">${c.dir==='Incoming'?'⬇️ In':'⬆️ Out'}</td>
        <td>${esc(c.number||'—')}</td><td>${esc(c.pbx_code||'—')}</td>
        ${showClient?`<td style="max-width:280px">${c.matches.map(m=>`${esc(m.name)}<span class="pbx-tag">${m.seg==='equity'?'EQ':'MF'}</span> <small style="color:#64748b">${esc(m.rm||'')}</small>`).join('<br>')}</td><td>${c.match_by==='code'?'Client Code':'Mobile'}</td>`:''}
        <td style="white-space:nowrap">${esc(c.dur||'—')}</td><td>${statusBadge(c.status)}</td></tr>`).join('')+`</tbody></table>`;
  }
  const chosen={};   // user ne khud dropdown badla — auto-suggestion use overwrite na kare
  function setAgent(sel){
    const a=sel.getAttribute('data-agent'); rmMap[a]=sel.value; chosen[a]=true;
    sel.classList.toggle('warn',!sel.value);
  }
  function exportUnmatched(){
    if(!parsed) return;
    const un=parsed.calls.filter(c=>!c.matches.length);
    dnXlsx('PBX_Not_Linked_'+today()+'.xlsx','PBX Calls — Not Linked to any Client',
      [{header:'Date',width:12},{header:'Time',width:10},{header:'Agent',width:12},{header:'Type',width:11},{header:'Number',width:16},{header:'PBX Code',width:12},{header:'Duration',width:13},{header:'Status',width:13,color:v=>dnStatusColor(v)}],
      un.map(c=>[fmtDate(c.date),c.time||'',c.agent||'',c.dir||'',c.number||'',c.pbx_code||'',c.dur||'',c.status||'']));
  }

  // ── IMPORT ───────────────────────────────────────────────────────────────
  async function doImport(){
    if(!parsed) return;
    const btn=$('pbxImportGo');
    btn.disabled=true; btn.textContent='⏳ Saving…';
    try{
      await window.waitForFdb(8000);
      if(!window.fdb) throw new Error('Could not connect to the server — please check the internet');
      // RM mapping save (auto-match wale bhi, taaki agli baar same rahe)
      [...new Set(parsed.calls.map(c=>c.agent).filter(Boolean))].forEach(a=>{
        if(chosen[a]){ if(!rmMap[a]) delete rmMap[a]; return; }          // khud chuna ("Client's RM" / "Keep as" = koi mapping nahi)
        if(!rmMap[a]){ const v=autoUser(a); if(v) rmMap[a]=v; else delete rmMap[a]; }
      });
      saveRmMap();

      const u=cur(), nowIso=new Date().toISOString();
      const entries=parsed.calls.map(c=>({
        id:'pbx_'+c.call_id, call_id:c.call_id,
        date:c.date, time:c.time||'', ts:`${c.date}T${c.time||'00:00:00'}+05:30`,
        dir:c.dir||'', number:c.number||'', mobile:c.mobile||'',
        dur:c.dur||'', dur_sec:c.dur_sec||0, status:c.status||'',
        agent:c.agent||'', by:c.system ? '' : ((c.agent && rmMap[c.agent]) || (isLine(c.agent) ? '' : (c.agent||''))),
        pbx_code:c.pbx_code||'', trunk:c.trunk||'', system:c.system||'',
        match_by:c.match_by||'', client_keys:c.matches.map(m=>m.seg+'|'+m.id),
        clients:c.matches.map(m=>({seg:m.seg,id:m.id,name:m.name})),
        uploaded_by:u?u.name:'', uploaded_at:nowIso
      }));
      btn.textContent='⏳ Saving calls…';
      const up=await upsertArch(KEY, entries, mergeCalls);   // same call = update, naya = add (double nahi)

      // Last Call Date — sirf Connected RM call (post-trade auto call nahi), aur sirf agar naya ho
      const latest={};   // seg|id → date
      entries.forEach(e=>{ if(e.system || !isConS(e.status)) return;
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
      refreshAfterImport([...new Set(entries.map(e=>e.date.slice(0,7)))]);
      toast(`✅ PBX calls saved — ${nf(up.added)} new, ${nf(up.updated)} already saved (updated) · Last Call Date updated for ${nf(updEq.length)} Equity and ${nf(updMf.length)} MF clients`,'success');
      try{ const pg=getCurrentPageId(); if(pg==='eq-clients') renderEqTable(); else if(pg==='mf-clients') renderMfTable(); updateBadges(); }catch(_){}
    }catch(e){
      console.log('PBX import err',e);
      toast('PBX import failed: '+(e.message||e),'error');
    }finally{ btn.disabled=false; btn.textContent=parsed?`Import ${nf(parsed.calls.length)} Calls`:'Import Calls'; }
  }

  // ── CLIENT HISTORY (Client Detail popup me) ──────────────────────────────
  async function loadHistory(id,seg,allMonths){
    ensureStyle();
    const box=$('pbxHistBox'); if(!box) return;
    box.innerHTML='<div class="pbx-load" style="padding:12px;justify-content:flex-start"><div class="pbx-spin" style="width:16px;height:16px;border-width:2px"></div> Loading PBX calls…</div>';
    try{
      await window.waitForFdb(8000);
      const months=await DB.listLogMonths(KEY);
      const use=allMonths?months:months.slice(0,3);
      const all=mergeCalls([].concat(...await Promise.all(use.map(m=>loadArch(KEY,m.month)))));   // device cache + double hatao
      const k=seg+'|'+id;
      const mine=all.filter(e=>(e.client_keys||[]).includes(k)).sort((a,b)=>String(b.ts).localeCompare(String(a.ts)));
      const more = !allMonths && months.length>3;
      const con=mine.filter(e=>!isSys(e) && isConS(e.status));
      let h=`<div class="form-section">📞 PBX Calls (${mine.length})${mine.length?` <span style="font-weight:600;color:var(--gray);text-transform:none;letter-spacing:0">· ${con.length} connected · talk time ${fmtDur(con.reduce((s,e)=>s+(e.dur_sec||0),0))}${allMonths?'':' · last 3 months'}</span>`:''}</div>`;
      if(!mine.length) h+=`<p style="color:var(--gray);font-size:.82rem">No PBX calls found for this client${allMonths?'':' in the last 3 months'}.</p>`;
      else h+=mine.slice(0,100).map(e=>`<div class="pbx-hist">
          <div class="top">${fmtDate(e.date)} · ${esc((e.time||'').slice(0,5))} — ${e.dir==='Incoming'?'⬇️ Incoming':'⬆️ Outgoing'} · ${esc(agentName(e))}${isSys(e)?' <span class="pbx-tag">auto call after trade</span>':''}</div>
          <div class="bot">${statusBadge(e.status)} <span>⏱ ${esc(e.dur||'—')}</span>${e.number?`<span>📱 ${esc(e.number)}</span>`:''}</div></div>`).join('')
        + (mine.length>100?`<p style="font-size:.75rem;color:var(--gray)">Showing the latest 100 calls only.</p>`:'');
      if(more) h+=`<button class="btn btn-outline" style="padding:5px 14px;margin-top:6px" onclick="PBX.loadHistory('${id}','${seg}',true)">📂 Show all months</button>`;
      box.innerHTML=h;
    }catch(e){
      box.innerHTML='<p style="color:var(--red);font-size:.8rem">Could not load PBX calls: '+esc(e.message||e)+'</p>';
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
    const byKey={}, byMob={}, byCode={}, cov={}, byCall={};
    const push=(map,k,e)=>{ (map[k]=map[k]||[]).push(e); };
    (entries||[]).forEach(e=>{
      if(!e || !e.date) return;
      const t0=e.time||'';
      if(t0){ const c=cov[e.date]=cov[e.date]||{from:t0,to:t0,calls:0}; if(t0<c.from)c.from=t0; if(t0>c.to)c.to=t0; c.calls++; }
      if(isSys(e)) return;            // post-trade auto call — RM call nahi, match me mat gino
      (e.client_keys||[]).forEach(k=>push(byKey,k+'|'+e.date,e));
      if(e.mobile) push(byMob,e.mobile+'|'+e.date,e);
      if(e.pbx_code) push(byCode,normCode(e.pbx_code)+'|'+e.date,e);
      if(e.call_id) byCall[String(e.call_id)]=e;
    });
    return {byKey,byMob,byCode,cov,byCall,entries:entries||[]};
  }
  /* ── Device cache (16-Dec-2026) ────────────────────────────────────────
     "Clear Cache" button sirf localStorage saaf karta hai — uske baad har
     baar PBX / call-log / order archive ka POORA mahina Firestore se dobara
     aata tha (aur usi waqt CRM baaki sab bhi re-sync kar raha hota hai), isliye
     popup der se khulta tha. Ab archive months browser ke IndexedDB me rakhe
     jaate hain (Clear Cache use nahi chhoota):
       • popup turant purane (device) data se banta hai
       • peeche se Firestore ka taaza data aata hai; kuch badla ho to
         screen khud refresh ho jaati hai (stale-while-revalidate)          */
  let idbP=null;
  function idb(){
    if(idbP) return idbP;
    idbP=new Promise(res=>{ try{ const r=indexedDB.open('dninvest_pbx_cache',1);
      r.onupgradeneeded=()=>{ try{ r.result.createObjectStore('kv'); }catch(_){} };
      r.onsuccess=()=>res(r.result); r.onerror=()=>res(null); r.onblocked=()=>res(null);
    }catch(e){ res(null); } });
    return idbP;
  }
  async function idbGet(k){ const db=await idb(); if(!db) return null;
    return new Promise(res=>{ try{ const q=db.transaction('kv').objectStore('kv').get(k); q.onsuccess=()=>res(q.result||null); q.onerror=()=>res(null); }catch(e){ res(null); } }); }
  async function idbSet(k,v){ const db=await idb(); if(!db) return; try{ db.transaction('kv','readwrite').objectStore('kv').put(v,k); }catch(e){} }

  const archMem={}, archFlight={};
  const sig = d => !d ? '' : d.length+'|'+((d[0]||{}).id||'')+'|'+((d[d.length-1]||{}).id||'');
  // key = 'pbx_calls' | 'call_logs' | 'trade_reco'; onUpdate = naya data aaya to kya karein
  // opts.fresh = server se taaza hi chahiye (upload / import ke turant baad)
  async function loadArch(key, month, onUpdate, opts){
    const ck=key+'|'+month, fresh=opts&&opts.fresh;
    const mem=archMem[ck];
    if(!fresh && mem && Date.now()-mem.at<60000) return mem.data;
    const fetchFresh=()=>{
      if(archFlight[ck]) return archFlight[ck];
      archFlight[ck]=(async()=>{
        try{
          await window.waitForFdb(8000);
          const d=await DB.fetchLogMonth(key,month) || [];
          archMem[ck]={at:Date.now(), data:d};
          idbSet(ck,{at:Date.now(), data:d});
          return d;
        }finally{ delete archFlight[ck]; }
      })();
      return archFlight[ck];
    };
    if(fresh) return fetchFresh();
    let base = mem ? mem.data : null;
    if(!base){ const st=await idbGet(ck); if(st && Array.isArray(st.data)){ base=st.data; archMem[ck]={at:0, data:base}; } }
    if(base){
      fetchFresh().then(d=>{ if(sig(d)!==sig(base) && onUpdate) onUpdate(); }).catch(e=>console.log('pbx bg refresh err',key,month,e));
      return base;
    }
    return fetchFresh();
  }
  function dropArch(key){ Object.keys(archMem).forEach(k=>{ if(k.startsWith(key+'|')) delete archMem[k]; }); }
  // naya data aaya — khuli screen chupchap dobara banao
  function onArchUpdate(){
    decorateSoon('eq-table','equity');
    const mod=$('pbxVerModal');
    if(mod && mod.classList.contains('open')) runVerify(true);
  }

  async function getMonth(m, force){
    const c=monthCache[m];
    const fresh = c && (Date.now()-c.at < (m===today().slice(0,7)?120000:600000));
    if(c && fresh && !force) return c.idx;
    if(loading[m]) return loading[m];
    loading[m]=(async()=>{
      try{
        const list=await loadArch(KEY,m,()=>{
          const d=(archMem[KEY+'|'+m]||{}).data||[];
          monthCache[m]={at:Date.now(), idx:buildIdx(mergeCalls(d))};
          onArchUpdate();
        }, {fresh:force==='fresh'});
        const merged=mergeCalls(list);
        monthCache[m]={at:Date.now(), idx:buildIdx(merged)};
        // purana double data mila — Admin ke liye server pe ek baar saaf karo
        if(merged.removed && canUse() && !cleaned[m]) autoCleanMonth(m).then(ok=>{ if(ok){ dropArch(KEY); dropArch(OKEY); getMonth(m,'fresh').then(onArchUpdate); } });
        return monthCache[m].idx;
      }catch(e){
        console.log('pbx month load err',m,e);
        // error par bhi khaali cache rakho — warna decorate baar-baar fetch karta rehta
        if(!c) monthCache[m]={at:Date.now(), idx:buildIdx([])};
        return monthCache[m].idx;
      }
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
  // PBX call kis RM ki — abhi ki mapping se (purani upload me 'by' agent naam hi ho sakta hai)
  // PBX naam → CRM user (POOJA → Puja), 30 sec cache
  const _uf={}; let _ufAt=0;
  const userFor = a => { if(Date.now()-_ufAt>30000){ Object.keys(_uf).forEach(k=>delete _uf[k]); _ufAt=Date.now(); } if(!(a in _uf)) _uf[a]=autoUser(a)||''; return _uf[a]; };
  let _eqAt=0, _eqById={};
  const eqById = () => { if(Date.now()-_eqAt>5000){ _eqById={}; (DB.get('eq_clients')||[]).forEach(c=>_eqById[c.id]=c); _eqAt=Date.now(); } return _eqById; };
  const agentName = e => {
    if(isSys(e)) return '🤖 Post-trade';
    const a=String(e.agent||'').toUpperCase().trim();
    if(a && (rmMap[a]||DEFAULT_ALIAS[a])) return rmMap[a]||DEFAULT_ALIAS[a];
    if(a && !isLine(a)) return userFor(a) || e.by || e.agent;      // POOJA → Puja (CRM ka naam)
    if(e.by && !isLine(e.by)) return e.by;
    // line (TRUNK4) bina mapping / agent hi nahi → client ka apna RM
    const k=(e.client_keys||[]).find(x=>String(x).startsWith('equity|')); const c=k && eqById()[k.slice(7)];
    return (c && c.rm) ? c.rm : '—';
  };
  const istTime = ts => { try{ const d=new Date(ts); if(isNaN(d)) return ''; return pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds()); }catch(e){ return ''; } };
  const istDate = ts => { try{ const d=new Date(ts); if(isNaN(d)) return ''; return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); }catch(e){ return ''; } };

  /* ── 👪 FAMILY (17-Dec-2026) ───────────────────────────────────────────
     RM ne family ke kisi aur member (pati / patni / beta …) se baat ki aur
     log doosre member ke account me kiya → pehle "❌ No call in PBX" aata tha.
     Ab do tarah se family maani jaati hai:
       1) Apne aap: Equity clients jinka mobile / alternate number / email
          same hai (par agar wo number/email 4 se zyada clients me hai — jaise
          office ka number — to nahi).
       2) Haath se: ❌ line par "👪 Talked to family?" → us din ki wo PBX call
          chuno (ya family member ka mobile likho). Link save hota hai
          crm_data/pbx_family me — aaj aur aage hamesha gina jaata hai.
     Family member se connected call = "👪 Verified via family" (alag status,
     seedha ✅ me mix nahi, taaki Admin alag se dekh sake).            */
  let famLinks=[], famLoaded=false, famP=null, famIdx=null, famIdxAt=0;
  async function loadFamily(force){
    if(famLoaded && !force) return famLinks;
    if(famP) return famP;
    famP=(async()=>{
      try{
        if(!famLoaded){ const st=await idbGet('pbx_family'); if(st && Array.isArray(st.links)){ famLinks=st.links; famLoaded=true; famIdx=null; } }
        const net=(async()=>{
          await window.waitForFdb(8000);
          if(!window.fdb) return;
          const d=await fdb.collection('crm_data').doc('pbx_family').get();
          const links=(d.exists && d.data() && d.data().data && Array.isArray(d.data().data.links)) ? d.data().data.links : [];
          const changed=JSON.stringify(links)!==JSON.stringify(famLinks);
          famLinks=links; famLoaded=true; famIdx=null; idbSet('pbx_family',{links});
          if(changed) onArchUpdate();
        })();
        if(!famLoaded || force) await net; else net.catch(e=>console.log('pbx family bg err',e));
      }catch(e){ console.log('pbx family load err',e); }
      finally{ famP=null; }
      return famLinks;
    })();
    return famP;
  }
  // client id → {ids:Set, nums:Set, why:{id|num: text}}
  function famIndex(){
    if(famIdx && Date.now()-famIdxAt<5000) return famIdx;
    const eq=eqById(), parent={};
    const find=x=>{ while(parent[x]!==undefined && parent[x]!==x){ parent[x]=parent[parent[x]]!==undefined?parent[parent[x]]:parent[x]; x=parent[x]; } return x; };
    const uni=(a,b)=>{ if(parent[a]===undefined) parent[a]=a; if(parent[b]===undefined) parent[b]=b; const ra=find(a), rb=find(b); if(ra!==rb) parent[ra]=rb; };
    const why={};
    // 1) apne aap: same mobile / alt / email (max 4 clients)
    const bucket={};
    Object.values(eq).forEach(c=>{
      [mob10(c.mobile), mob10(c.alt_mobile)].forEach(m=>{ if(m) (bucket['m'+m]=bucket['m'+m]||new Set()).add(c.id); });
      const em=String(c.email||'').trim().toLowerCase(); if(/@/.test(em)) (bucket['e'+em]=bucket['e'+em]||new Set()).add(c.id);
    });
    Object.entries(bucket).forEach(([k,set])=>{
      if(set.size<2 || set.size>4) return;
      const ids=[...set]; ids.slice(1).forEach(id=>{ uni(ids[0],id); why[ids[0]+'~'+id]=why[id+'~'+ids[0]]=(k[0]==='m'?'same mobile':'same email'); });
    });
    // 2) haath se jode gaye links
    const nums={};   // group-root → Set(num) — baad me root se jodo
    famLinks.forEach(l=>{
      if(!l || !l.a) return;
      if(l.b){ uni(l.a,l.b); why[l.a+'~'+l.b]=why[l.b+'~'+l.a]='linked by '+(l.by||'?'); }
      else if(l.num){ if(parent[l.a]===undefined) parent[l.a]=l.a; (nums[l.a]=nums[l.a]||[]).push(l.num); why[l.a+'~#'+l.num]='linked by '+(l.by||'?'); }
    });
    const groups={};
    Object.keys(parent).forEach(id=>{ const r=find(id); (groups[r]=groups[r]||{ids:new Set(),nums:new Set()}).ids.add(id); });
    Object.entries(nums).forEach(([id,arr])=>{ const g=groups[find(id)]; arr.forEach(n=>g.nums.add(n)); });
    const byId={};
    Object.values(groups).forEach(g=>g.ids.forEach(id=>byId[id]=g));
    famIdx={byId, why}; famIdxAt=Date.now();
    return famIdx;
  }
  // family members ki connected calls (us din, optional time limit tak); har call pe _via = kisse baat hui
  function famCalls(idx, c, date, maxSec){
    if(!c || !c.id) return [];
    const fi=famIndex(), g=fi.byId[c.id]; if(!g) return [];
    const eq=eqById(), out={};
    const add=(e,via)=>{ if(isSys(e) || !isConS(e.status)) return; if(maxSec!=null && toSec(e.time)>maxSec) return; if(!out[e.id]) out[e.id]={...e, _via:via}; };
    g.ids.forEach(id=>{ if(id===c.id) return; const m=eq[id]; if(!m) return; lookupCalls(idx,'equity',m,date).forEach(e=>add(e, m.name||m.code||'family')); });
    g.nums.forEach(n=>{ (idx.byMob[n+'|'+date]||[]).forEach(e=>add(e, n)); });
    return Object.values(out).sort((a,b)=>String(a.time).localeCompare(String(b.time)));
  }
  function famWhy(cid, e){
    const fi=famIndex(); const keys=(e.client_keys||[]).filter(k=>k.startsWith('equity|')).map(k=>k.slice(7));
    for(const k of keys){ const w=fi.why[cid+'~'+k]; if(w) return w; }
    if(e.mobile && fi.why[cid+'~#'+e.mobile]) return fi.why[cid+'~#'+e.mobile];
    return 'family';
  }
  async function saveFamily(mutate){
    await window.waitForFdb(8000);
    if(!window.fdb) throw new Error('Could not connect to the server — please check the internet');
    const ref=fdb.collection('crm_data').doc('pbx_family');
    let links=[];
    await fdb.runTransaction(async tx=>{
      const d=await tx.get(ref);
      links=(d.exists && d.data() && d.data().data && Array.isArray(d.data().data.links)) ? d.data().data.links.slice() : [];
      links=mutate(links);
      tx.set(ref, {data:DB._clean({links}), updated:new Date().toISOString()});
    });
    famLinks=links; famLoaded=true; famIdx=null; idbSet('pbx_family',{links});
  }

  // → {k:'ok'|'fam'|'try'|'bad'|'late'|'none', calls:[], cov, logT}
  function verify(seg, c, date, logTs){
    date=String(date||'').slice(0,10);
    if(!date) return {k:'none',calls:[]};
    const idx=idxFor(date); if(!idx) return {k:'none',calls:[]};
    const cov=idx.cov[date]; if(!cov) return {k:'none',calls:[]};
    const calls=lookupCalls(idx,seg,c,date);
    if(calls.some(e=>/connected/i.test(e.status)&&!/not connected/i.test(e.status))) return {k:'ok',calls,cov};
    if(seg==='equity'){ const fc=famCalls(idx,c,date); if(fc.length) return {k:'fam',calls:fc.concat(calls),cov}; }
    if(calls.length) return {k:'try',calls,cov};
    const logT = (logTs && istDate(logTs)===date) ? istTime(logTs) : '';
    if(logT){ if(logT>cov.to && cov.to<FULL_DAY_AFTER) return {k:'late',calls,cov,logT}; return {k:'bad',calls,cov,logT}; }
    if(cov.to<FULL_DAY_AFTER) return {k:'late',calls,cov};
    return {k:'bad',calls,cov};
  }
  const VI = {
    ok:  {ic:'✅', col:'#0f7a45', bg:'#ecfdf5', chip:'#d1fae5', lbl:'Verified — call found',  xl:{bg:'FFC6EFCE',font:'FF006100'}},
    try: {ic:'🟠', col:'#b45309', bg:'#fffbeb', chip:'#fef3c7', lbl:'Only a missed / failed attempt', xl:{bg:'FFFFEB9C',font:'FF9C6500'}},
    fam: {ic:'👪', col:'#6d28d9', bg:'#f5f3ff', chip:'#ede9fe', lbl:'Verified via family member', xl:{bg:'FFE4DFEC',font:'FF5B21B6'}},
    bad: {ic:'❌', col:'#b91c1c', bg:'#fef2f2', chip:'#fee2e2', lbl:'No call in PBX',          xl:{bg:'FFFFC7CE',font:'FF9C0006'}},
    late:{ic:'❔', col:'#64748b', bg:'#f8fafc', chip:'#f1f5f9', lbl:'Cannot verify yet',       xl:null},
    none:{ic:'',   col:'#94a3b8', bg:'#ffffff', lbl:'No PBX file for this day', xl:null}
  };
  function verTip(v){
    const cv=v.cov?` (PBX file covers ${v.cov.from.slice(0,5)}–${v.cov.to.slice(0,5)})`:'';
    if(v.k==='fam') return `Spoke to a family member${cv}\n`+v.calls.filter(e=>e._via).map(e=>`${(e.time||'').slice(0,5)} · ${agentName(e)} · with ${e._via} · ${e.dur||'—'}`).join('\n');
    if(v.k==='ok'||v.k==='try') return `${VI[v.k].lbl}${cv}\n`+v.calls.map(e=>`${(e.time||'').slice(0,5)} ${e.dir==='Incoming'?'In':'Out'} · ${agentName(e)} · ${e.dur||'—'} · ${e.status}`).join('\n');
    if(v.k==='bad') return `No PBX call with this client on this day${cv}${v.logT?`\nRM logged the call at ${v.logT.slice(0,5)}`:''}\nThe RM may have updated it by mistake (or called from a personal mobile).`;
    if(v.k==='late') return `Cannot verify yet${cv}${v.logT?`\nRM logged at ${v.logT.slice(0,5)} — the PBX file does not cover that time.`:'\nThe PBX file does not cover the full day.'}\nUpload the full-day file to check.`;
    return 'No PBX file uploaded for this day';
  }

  // ── 1) Table icons ──────────────────────────────────────────────────────
  function latestLogTs(){
    const m={};
    (DB.get('call_logs')||[]).forEach(l=>{ if(!l||!l.client_id) return; const k=l.client_id+'|'+l.date; if(!m[k] || String(l.ts)>String(m[k])) m[k]=l.ts; });
    return m;
  }
  // Table render par kai mutation ek saath aate hain — ek frame me ek hi baar chalao
  const pending={};
  function decorateSoon(id,seg){
    if(pending[id]) return;
    pending[id]=true;
    requestAnimationFrame(()=>{ pending[id]=false; decorate(id,seg); });
  }
  function decorate(containerId, seg){
    if(!canSee()) return;
    const box=$(containerId); if(!box) return;
    const table=box.querySelector('table'); if(!table) return;
    const ths=[...table.querySelectorAll('thead th')];
    const lc=ths.findIndex(th=>/last\s*call/i.test(th.textContent||''));
    if(lc<0) return;
    const trs=table.querySelectorAll('tbody tr'); if(!trs.length) return;
    const clients={}; (DB.get(seg==='equity'?'eq_clients':'mf_clients')||[]).forEach(c=>clients[c.id]=c);
    let logs=null; const need=new Set();
    trs.forEach(tr=>{
      const b=tr.querySelector('[onclick*="viewClient"]'); if(!b) return;
      const m=(b.getAttribute('onclick')||'').match(/viewClient\('([^']+)'/); if(!m) return;
      const c=clients[m[1]]; if(!c || !c.last_call_date) return;
      const d=String(c.last_call_date).slice(0,10);
      if(!idxFor(d)){ need.add(d.slice(0,7)); return; }
      const cell=tr.children[lc]; if(!cell) return;
      const old=cell.querySelector('.pbxv'); if(old) old.remove();
      if(!logs) logs=latestLogTs();
      const v=verify(seg,c,d,logs[c.id+'|'+d]);
      if(v.k==='none') return;
      const sp=document.createElement('span');
      sp.className='pbxv'; sp.textContent=VI[v.k].ic; sp.title=verTip(v);
      sp.style.cssText='margin-left:4px;cursor:help;font-size:.8em';
      cell.appendChild(sp);
      if(v.k==='bad'){ cell.style.background='#fee2e2'; cell.style.color='#b91c1c'; cell.style.fontWeight='700'; }
    });
    need.forEach(mo=>getMonth(mo).then(()=>decorateSoon(containerId,seg)));
  }
  function startObservers(){
    if(obsStarted) return; obsStarted=true;
    [['eq-table','equity']].forEach(([id,seg])=>{   // verification sirf Equity clients ki
      const el=$(id); if(!el) return;
      new MutationObserver(()=>decorateSoon(id,seg)).observe(el,{childList:true});
      decorateSoon(id,seg);
    });
    const t=today(); const prev=(()=>{ const d=new Date(t+'T00:00:00'); d.setDate(0); return d.getFullYear()+'-'+pad(d.getMonth()+1); })();
    Promise.all([getMonth(t.slice(0,7)),getMonth(prev),loadFamily().catch(()=>[])]).then(()=>{ decorateSoon('eq-table','equity'); });
  }
  function refreshAfterImport(months){
    Object.keys(monthCache).forEach(k=>delete monthCache[k]);
    dropArch(KEY);
    const ms=[...new Set([today().slice(0,7)].concat(months||[]))];
    Promise.all(ms.map(m=>getMonth(m,'fresh'))).then(()=>{ decorateSoon('eq-table','equity'); });
  }

  // ── 2) 🔍 Call Verification report ───────────────────────────────────────
  let vRows=[];
  function ensureVerifyModal(){
    ensureStyle();
    if($('pbxVerModal')) return;
    const d=document.createElement('div');
    d.className='modal-overlay'; d.id='pbxVerModal';
    d.onclick=e=>{ if(e.target===d) closeModal('pbxVerModal'); };
    d.innerHTML=`
    <div class="modal wide" style="width:min(1250px,97vw);max-width:97vw">
      <div class="modal-hdr"><h3>🔍 Call Verification</h3><button class="modal-close" onclick="closeModal('pbxVerModal')">×</button></div>
      <div class="modal-body">
        <div class="pbx-tabs" style="margin-top:0">
          <button class="pbx-tab on" id="pbxv-t-logs" onclick="PBX.setTab('logs')">📞 Call logs vs PBX</button>
          <button class="pbx-tab" id="pbxv-t-orders" onclick="PBX.setTab('orders')">📑 Orders vs PBX calls</button>
        </div>
        <div class="pbx-toolbar">
          <label>📅 Date <input type="date" id="pbxv-date" onchange="PBX.runVerify()"></label>
          <select id="pbxv-rm" onchange="PBX.renderVerify()"><option value="">All RMs</option></select>
          <select id="pbxv-k" onchange="PBX.renderVerify()"></select>
          <label id="pbxv-exec-w" style="display:none;font-weight:600"><input type="checkbox" id="pbxv-exec" onchange="PBX.renderVerify()"> Executed orders only</label>
          <button class="btn btn-outline" style="padding:6px 14px" onclick="PBX.exportVerify()">⬇️ Excel</button>
          <button class="btn btn-teal" id="pbxv-up" style="display:none;padding:6px 14px" onclick="document.getElementById('pbxv-ofile').click()">⬆️ Upload order-call file</button>
          <input type="file" id="pbxv-ofile" accept=".csv,.xlsx,.xls" style="display:none" onchange="PBX.handleOrderFile(this)">
        </div>
        <div id="pbxv-cov"></div>
        <div class="pbx-sub" id="pbxv-info" style="margin-bottom:10px"></div>
        <div class="pbx-legend" id="pbxv-legend"></div>
        <div id="pbxv-body"></div>
      </div>
    </div>`;
    document.body.appendChild(d);
    applyTab();
  }
  // ── Tabs: 'logs' = RM call log vs PBX, 'orders' = broker order file vs PBX ──
  let vTab='logs';
  const LOG_INFO = 'Every <b>Equity</b> client called on this day (call log, or Last Call Date changed in the form) is checked against the PBX — by Client Code or mobile number. Each client is counted under <b>their own RM</b>.';
  const ORD_INFO = 'Every order in the broker’s order-call file is checked against the PBX: was there a call with the client <b>before the order was placed</b>? Matched by Client Code, mobile number, and the call IDs the broker gives. Each order is counted under the <b>client’s own RM</b>.';
  const legendHtml = (map,keys) => keys.map(k=>`<span style="background:${map[k].chip||map[k].bg};color:${map[k].col}">${map[k].ic} ${map[k].lbl}</span>`).join('');
  function applyTab(){
    const o = vTab==='orders';
    $('pbxv-t-logs').classList.toggle('on',!o); $('pbxv-t-orders').classList.toggle('on',o);
    const k=$('pbxv-k');
    k.innerHTML = o
      ? '<option value="">All results</option><option value="bad">❌ No call with client</option><option value="after">⏱️ Call only after order</option><option value="try">🟠 Only missed call before order</option><option value="fam">👪 Call with family before order</option><option value="ok">✅ Call before order</option><option value="late">❔ Cannot verify yet</option><option value="nonreco">⚠️ Broker: Non Reconciled</option>'
      : '<option value="">All results</option><option value="bad">❌ No call in PBX</option><option value="try">🟠 Only an attempt</option><option value="fam">👪 Verified via family</option><option value="ok">✅ Verified</option><option value="late">❔ Cannot verify yet</option>';
    $('pbxv-exec-w').style.display = o ? '' : 'none';
    $('pbxv-up').style.display = (o && canUse()) ? '' : 'none';
    $('pbxv-info').innerHTML = o ? ORD_INFO : LOG_INFO;
    $('pbxv-legend').innerHTML = o ? legendHtml(OI,['ok','fam','try','after','bad','late']) : legendHtml(VI,['ok','fam','try','bad','late']);
  }
  function setTab(t){ vTab=t; applyTab(); runVerify(); }
  async function openVerify(date){
    if(!canSee()){ toast('This report is not available for your login','error'); return; }
    ensureVerifyModal();
    $('pbxVerModal').classList.add('open');
    // RM: sirf apna — RM dropdown chhupa do, heading me naam
    const me=myRm();
    $('pbxv-rm').style.display = me ? 'none' : '';
    $('pbxVerModal').querySelector('.modal-hdr h3').textContent = me ? `🔍 My Call Verification — ${me}` : '🔍 Call Verification';
    const inp=$('pbxv-date');
    if(date) inp.value=date;
    if(!inp.value){
      // default: sabse naya din jiski PBX file upload hui
      $('pbxv-body').innerHTML='<div class="pbx-load"><div class="pbx-spin"></div> Loading…</div>';
      const idx=await getMonth(today().slice(0,7));
      let ds=Object.keys(idx.cov).sort();
      if(!ds.length){ const d=new Date(today()+'T00:00:00'); d.setDate(0); const p=await getMonth(d.getFullYear()+'-'+pad(d.getMonth()+1)); ds=Object.keys(p.cov).sort(); }
      inp.value = ds.length ? ds[ds.length-1] : today();
    }
    runVerify();
  }
  async function runVerify(quiet){
    if(quiet===true){} else quiet=false;        // onchange se event aata hai — use 'quiet' mat samjho
    if(vTab==='orders') return runOrders(quiet);
    const date=$('pbxv-date').value; if(!date) return;
    const body=$('pbxv-body');
    if(!quiet) body.innerHTML='<div class="pbx-load"><div class="pbx-spin"></div> Loading PBX calls and RM call logs…</div>';
    try{
      const m=date.slice(0,7);
      const clP=loadArch('call_logs',m,onArchUpdate).catch(()=>[]);   // saath-saath mangao
      const fmP=loadFamily().catch(()=>[]);
      const idx=await getMonth(m,true);
      await fmP;
      // RM ke call logs: live + archive (dedupe by id)
      const byId={};
      // sirf Equity clients ke logs; Megha / Anjali (back office) ke logs bahar
      const want = l => l && l.date===date && l.seg!=='mf' && l.seg!=='lead' && !isExcl(l.by);
      (DB.get('call_logs')||[]).forEach(l=>{ if(want(l)) byId[l.id]=l; });
      try{ (await clP).forEach(l=>{ if(want(l)&&!byId[l.id]) byId[l.id]=l; }); }catch(_){}
      if(!rmMapLoaded) await Promise.race([loadRmMap(), sleep(1500)]);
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
      [['equity',eq]].forEach(([seg,map])=>Object.values(map).forEach(c=>{
        if(String(c.last_call_date||'').slice(0,10)===date && !per[seg+'|'+c.id]) per[seg+'|'+c.id]={seg,id:c.id,logs:[],formOnly:true};
      }));
      vRows=Object.values(per).map(p=>{
        const c=(p.seg==='equity'?eq:p.seg==='mf'?mf:ld)[p.id] || {id:p.id,name:(p.logs[0]||{}).client_name||'—',mobile:''};
        p.logs.sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
        const last=p.logs[p.logs.length-1]||{};
        const v=verify(p.seg==='lead'?'lead':p.seg, c, date, last.ts);
        return {seg:p.seg, id:p.id, name:c.name||last.client_name||'—', code:c.code||'', mobile:c.mobile||'',
          rm:c.rm||last.rm||'—', by:last.by||(p.formOnly?'(form edit)':''), logT:last.ts?istTime(last.ts):'',
          note:last.note||'', status:last.status||'', nLogs:p.logs.length, formOnly:!!p.formOnly, v};
      }).filter(r=>!isExcl(r.rm) && (!myRm() || sameRm(r.rm,myRm())));   // back-office RM bahar; RM ko sirf apne clients
      const cov=idx.cov[date];
      $('pbxv-cov').innerHTML = cov
        ? `<div class="pbx-cov">📞 PBX file for this day covers <b>${cov.from.slice(0,5)} – ${cov.to.slice(0,5)}</b> · ${nf(cov.calls)} calls${cov.to<FULL_DAY_AFTER?' <span style="color:#b45309;font-weight:700">· Not the full day — calls logged after this time show ❔</span>':''}</div>`
        : '<div class="pbx-cov warn">⚠️ No PBX file has been uploaded for this day. Please use <b>📞 PBX Import</b> first.</div>';
      // RM filter options
      const sel=$('pbxv-rm'), keep=sel.value;
      const rms=[...new Set(vRows.map(r=>r.rm).filter(Boolean))].sort();
      sel.innerHTML='<option value="">All RMs</option>'+rms.map(r=>`<option ${r===keep?'selected':''}>${esc(r)}</option>`).join('');
      renderVerify();
    }catch(e){ body.innerHTML='<div class="pbx-err">Could not load: '+esc(e.message||e)+'</div>'; }
  }
  function renderVerify(){
    if(vTab==='orders') return renderOrders();
    const body=$('pbxv-body'); if(!body) return;
    const date=$('pbxv-date').value;
    const fr=myRm() || $('pbxv-rm').value, fk=$('pbxv-k').value;
    const idx=idxFor(date), me=myRm();
    // RM summary (sab rows par, filter se pehle)
    const sum={};
    vRows.forEach(r=>{ const s=sum[r.rm||'—']=sum[r.rm||'—']||{n:0,ok:0,fam:0,try:0,bad:0,late:0,none:0}; s.n++; s[r.v.k]++; });
    // PBX me RM ki asli calls (agent→CRM naam)
    const pbxBy={};
    (idx?idx.entries:[]).filter(e=>e.date===date && !isSys(e)).forEach(e=>{ const k=agentName(e); if(isExcl(k) || (me && !sameRm(k,me))) return; const s=pbxBy[k]=pbxBy[k]||{t:0,c:0,talk:0}; s.t++; if(/connected/i.test(e.status)&&!/not connected/i.test(e.status)){ s.c++; s.talk+=e.dur_sec||0; } });
    const names=[...new Set([...Object.keys(sum),...Object.keys(pbxBy)])].filter(n=>!me||sameRm(n,me)).sort((a,b)=>(a==='—')-(b==='—')||a.localeCompare(b));
    const T={n:0,ok:0,fam:0,try:0,bad:0,late:0,t:0,c:0,talk:0};
    names.forEach(n=>{ const s=sum[n]||{}, p=pbxBy[n]||{}; ['n','ok','fam','try','bad','late'].forEach(k=>T[k]+=s[k]||0); T.t+=p.t||0; T.c+=p.c||0; T.talk+=p.talk||0; });
    let h=`<div class="pbx-stats" style="margin-top:4px">
        ${stat(T.n,'Clients called (CRM)','#0f1f3d')}${stat(T.ok,'✅ Verified','#0f7a45')}${stat(T.fam,'👪 Via family','#6d28d9')}${stat(T.try,'🟠 Attempt only','#b45309')}${stat(T.bad,'❌ Not in PBX','#b91c1c')}${stat(T.late,'❔ Cannot verify','#64748b')}${stat(T.c,'📞 PBX connected calls','#0891b2')}
      </div>
      <div class="pbx-h">👤 RM summary — ${fmtDate(date)} <small>${me?'Your Equity clients only':'Equity clients only, grouped by the client’s RM · Megha and Anjali (back office) are not counted · Click a row to see only that RM'}</small></div>
      <div class="pbx-box" style="margin-bottom:6px"><table class="pbx-tbl"><thead><tr>
      <th>RM</th><th class="num">Clients called (CRM)</th><th class="num">✅ Verified</th><th class="num">👪 Via family</th><th class="num">🟠 Attempt only</th><th class="num">❌ Not in PBX</th><th class="num">❔ Cannot verify</th><th class="num">PBX calls (total / connected)</th><th class="num">PBX talk time</th></tr></thead><tbody>`+
      (names.length? names.map(n=>{ const s=sum[n]||{n:0,ok:0,fam:0,try:0,bad:0,late:0}; const p=pbxBy[n]||{t:0,c:0,talk:0};
        const pct=s.n? Math.round(100*s.bad/s.n):0;
        const trOpen = me ? '<tr>' : `<tr style="cursor:pointer;${fr===n?'background:#eef6ff':''}" onclick="document.getElementById('pbxv-rm').value='${esc(n).replace(/'/g,"\\'")}';PBX.renderVerify()">`;
        return `${trOpen}
          <td><b>${esc(n)}</b></td><td class="num">${s.n}</td><td class="num" style="color:#0f7a45;font-weight:700">${s.ok}</td><td class="num" style="color:#6d28d9;font-weight:700">${s.fam||0}</td><td class="num" style="color:#b45309">${s.try}</td>
          <td class="num" style="${s.bad?'background:#fee2e2;color:#b91c1c;font-weight:800':''}">${s.bad}${s.bad?` <small>(${pct}%)</small>`:''}</td><td class="num" style="color:#64748b">${s.late}</td>
          <td class="num">${nf(p.t)} / ${nf(p.c)}</td><td class="num">${fmtDur(p.talk)}</td></tr>`; }).join('')
      : '<tr><td colspan="9" class="pbx-empty">No data for this day</td></tr>')+`</tbody>${names.length>1?`<tfoot><tr><td>TOTAL</td><td class="num">${nf(T.n)}</td><td class="num">${nf(T.ok)}</td><td class="num">${nf(T.fam)}</td><td class="num">${nf(T.try)}</td><td class="num">${nf(T.bad)}${T.n&&T.bad?` <small>(${Math.round(100*T.bad/T.n)}%)</small>`:''}</td><td class="num">${nf(T.late)}</td><td class="num">${nf(T.t)} / ${nf(T.c)}</td><td class="num">${fmtDur(T.talk)}</td></tr></tfoot>`:''}</table></div>`;
    const list=vRows.filter(r=>(!fr||r.rm===fr)&&(!fk||r.v.k===fk))
      .sort((a,b)=>({bad:0,try:1,late:2,fam:3,ok:4,none:5}[a.v.k]-{bad:0,try:1,late:2,fam:3,ok:4,none:5}[b.v.k]) || String(a.rm).localeCompare(String(b.rm)));
    h+=`<div class="pbx-h">📋 Clients (${list.length})${(fr&&!me)?` <small>RM: <b>${esc(fr)}</b> · <a href="#" style="color:var(--teal)" onclick="event.preventDefault();document.getElementById('pbxv-rm').value='';PBX.renderVerify()">show all</a></small>`:''}</div>
      <div class="pbx-box scroll" style="max-height:48vh"><table class="pbx-tbl"><thead><tr>
      <th>Result</th><th>Client</th><th>Code / Mobile</th><th>RM</th><th>Logged by</th><th>Log time</th><th>RM note</th><th>PBX calls that day</th></tr></thead><tbody>`+
      (list.length? list.map(r=>{ const vi=VI[r.v.k];
        return `<tr style="background:${vi.bg}">
          <td style="white-space:nowrap;color:${vi.col};font-weight:700" title="${esc(verTip(r.v))}">${vi.ic||'—'} ${vi.lbl}${famCell('logs', r.seg==='equity'?r.id:'', r.id, r.v)}</td>
          <td><a href="#" onclick="event.preventDefault();${r.seg==='lead'?`viewLeadCalls('${r.id}')`:`viewClient('${r.id}','${r.seg}')`}" style="color:var(--navy);font-weight:700">${esc(r.name)}</a><span class="pbx-tag">${r.seg==='equity'?'EQ':r.seg==='mf'?'MF':'Lead'}</span></td>
          <td>${esc(r.code||'')}${r.code&&r.mobile?'<br>':''}<small>${esc(r.mobile||'')}</small></td>
          <td><b>${esc(r.rm||'—')}</b></td>
          <td>${esc(r.by||'—')}${r.nLogs>1?` <small>(${r.nLogs} logs)</small>`:''}</td>
          <td>${r.formOnly?'<small style="color:#64748b">form edit</small>':esc((r.logT||'').slice(0,5))}</td>
          <td style="max-width:260px">${esc(r.status?r.status+' — ':'')}${esc(r.note||'')}</td>
          <td>${callList(r.v.calls)}</td></tr>`;}).join('')
      : '<tr><td colspan="8" class="pbx-empty">No records</td></tr>')+`</tbody></table></div>`;
    body.innerHTML=h;
  }
  function callLine(e,extra){ return `<span style="${extra||''}">${esc((e.time||'').slice(0,5))} ${e.dir==='Incoming'?'⬇️':'⬆️'} ${esc(agentName(e))} · ${esc(e.dur||'')} · <span style="color:${isConS(e.status)?'#0f7a45':'#b91c1c'}">${esc(e.status)}</span>${e._via?` · <b style="color:#6d28d9">👪 ${esc(e._via)}</b>`:''}</span>`; }
  function callList(calls,max){
    max=max||4; if(!calls||!calls.length) return '—';
    const shown=calls.slice(0,max), more=calls.length-shown.length;
    return shown.map(e=>callLine(e)).join('<br>')+(more>0?`<br><small style="color:#64748b" title="${esc(calls.slice(max).map(e=>`${(e.time||'').slice(0,5)} ${agentName(e)} ${e.dur||''} ${e.status}`).join('\n'))}">+${more} more call(s)</small>`:'');
  }
  function exportVerify(){
    if(vTab==='orders') return exportOrders();
    const date=$('pbxv-date').value;
    const fr=myRm() || $('pbxv-rm').value, fk=$('pbxv-k').value;
    const list=vRows.filter(r=>(!fr||r.rm===fr)&&(!fk||r.v.k===fk));
    const byLbl={}; Object.values(VI).forEach(v=>{ byLbl[v.lbl]=v.xl; });
    const col=v=>byLbl[v]||null;
    dnXlsx('Call_Verification_'+date+'.xlsx','Call Verification — RM call log vs PBX — '+fmtDate(date),
      [{header:'Result',width:28,color:col},{header:'Client',width:28},{header:'Segment',width:8},{header:'Code',width:11},{header:'Mobile',width:13},{header:'RM',width:12},{header:'Logged By',width:12},{header:'Log Time',width:9},{header:'Call Status',width:12},{header:'RM Note',width:40},{header:'PBX Calls',width:50}],
      list.map(r=>[VI[r.v.k].lbl, r.name, r.seg==='equity'?'EQ':r.seg==='mf'?'MF':'Lead', r.code, r.mobile, r.rm, r.by, r.formOnly?'form edit':(r.logT||'').slice(0,5), r.status, r.note,
        (r.v.calls||[]).map(e=>`${(e.time||'').slice(0,5)} ${e.dir} ${agentName(e)} ${e.dur||''} ${e.status}`).join(' | ')]));
  }

  /* ═════════════════════════════════════════════════════════════════════════
     📑 ORDERS vs PBX CALLS (16-Dec-2026)
     Broker ki "order-call reconciliation" file (CSV/Excel — Order Id, S2K Id,
     Order Time, Script, Qty, Rate, Status, Matching CallIds ...) upload karo.
     Har order ke liye dekho: order lagne se PEHLE us client se PBX call hui?
       ✅ connected call order se pehle (ya 1 min ke andar)
       🟠 sirf missed / failed call pehle
       ⏱️ call hui par order ke BAAD
       ❌ us din client se koi call nahi
       ❔ PBX file order ke time tak ki nahi
     Client match: S2K Id = Equity Client Code → client ka RM. Broker ki
     Matching CallIds bhi PBX archive me dhoondhi jaati hain (★).
     Storage: crm_data/logarch_trade_reco_<YYYY-MM>_pN (order id se dedupe).
     ═════════════════════════════════════════════════════════════════════════ */
  const OKEY='trade_reco';
  let oRows=[];
  const OI = {
    ok:   {ic:'✅', col:'#0f7a45', bg:'#ecfdf5', chip:'#d1fae5', lbl:'Call before order',            xl:{bg:'FFC6EFCE',font:'FF006100'}},
    fam:  {ic:'👪', col:'#6d28d9', bg:'#f5f3ff', chip:'#ede9fe', lbl:'Call with family before order', xl:{bg:'FFE4DFEC',font:'FF5B21B6'}},
    try:  {ic:'🟠', col:'#b45309', bg:'#fffbeb', chip:'#fef3c7', lbl:'Only missed call before order', xl:{bg:'FFFFEB9C',font:'FF9C6500'}},
    after:{ic:'⏱️', col:'#0369a1', bg:'#f0f9ff', chip:'#e0f2fe', lbl:'Call only after order',        xl:{bg:'FFE4DFEC',font:'FF5B21B6'}},
    bad:  {ic:'❌', col:'#b91c1c', bg:'#fef2f2', chip:'#fee2e2', lbl:'No call with client',          xl:{bg:'FFFFC7CE',font:'FF9C0006'}},
    late: {ic:'❔', col:'#64748b', bg:'#f8fafc', chip:'#f1f5f9', lbl:'Cannot verify yet',            xl:null},
    none: {ic:'',   col:'#94a3b8', bg:'#ffffff', chip:'#f8fafc', lbl:'No PBX file for this day',     xl:null}
  };
  const toSec = t => { const m=String(t||'').match(/(\d+):(\d+)(?::(\d+))?/); return m ? (+m[1])*3600+(+m[2])*60+(+(m[3]||0)) : null; };
  const gapTxt = s => { s=Math.max(0,Math.round(s)); const h=Math.floor(s/3600), m=Math.floor((s%3600)/60); return h?`${h}h ${m}m`:m?`${m} min`:`${s}s`; };
  const isCon = e => /connected/i.test(e.status) && !/not connected/i.test(e.status);
  const isExec = o => /execut/i.test(o.status||'');
  const isNonReco = o => /non\s*reconcil/i.test(o.reco||'');

  function orderVerdict(o, client, idx){
    const cov = idx && idx.cov[o.date];
    const out = {k:'none', calls:[], cov};
    if(!idx || !cov) return out;
    const map={};
    if(client) lookupCalls(idx,'equity',client,o.date).forEach(e=>map[e.id]=e);
    else (idx.byCode[normCode(o.code)+'|'+o.date]||[]).forEach(e=>map[e.id]=e);
    (o.call_ids||[]).forEach(id=>{ const e=idx.byCall[id]; if(e && e.date===o.date) map[e.id]=e; });
    const calls=Object.values(map).sort((a,b)=>String(a.time).localeCompare(String(b.time)));
    out.calls=calls;
    const ot=toSec(o.time);
    const before=calls.filter(e=>toSec(e.time)<=ot+60);
    const conB=before.filter(isCon);
    if(conB.length){ out.k='ok'; out.gap=ot-toSec(conB[conB.length-1].time); return out; }
    const fb = client ? famCalls(idx, client, o.date, ot+60) : [];      // family member se order se pehle baat
    if(fb.length){ out.k='fam'; out.gap=ot-toSec(fb[fb.length-1].time); out.calls=calls.concat(fb).sort((a,b)=>String(a.time).localeCompare(String(b.time))); return out; }
    if(before.length){ out.k='try'; return out; }
    if(toSec(cov.from)>ot){ out.k='late'; return out; }        // PBX file order ke baad se shuru
    if(calls.length){ out.k='after'; out.gap=toSec(calls[0].time)-ot; return out; }
    out.k = toSec(cov.to)>=ot ? 'bad' : 'late';
    return out;
  }

  function parseOrderFile(wb){
    const out=[];
    wb.SheetNames.forEach(sn=>{
      const rows=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:'',raw:true});
      let hi=-1; const col={};
      for(let i=0;i<Math.min(rows.length,40);i++){
        const h=rows[i].map(x=>clean(x).toLowerCase());
        if(h.includes('order id') && h.some(x=>/s2k/.test(x))){ hi=i; h.forEach((x,j)=>{ if(x && col[x]==null) col[x]=j; }); break; }
      }
      if(hi<0) return;
      const g=(r,n)=>{ if(col[n]!=null) return r[col[n]]; for(const k in col) if(k.startsWith(n)) return r[col[k]]; return ''; };
      for(let i=hi+1;i<rows.length;i++){
        const r=rows[i]; const oid=clean(g(r,'order id')); if(!oid || !/\d/.test(oid)) continue;
        const raw=g(r,'order time'); let date='', time='';
        if(raw instanceof Date && !isNaN(raw)){ const f=fromDateObj(raw); date=f.date; time=f.time; }
        else { const m=clean(raw).match(RX_DT); if(m){ date=`${m[3]}-${pad(m[2])}-${pad(m[1])}`; time=`${pad(m[4])}:${m[5]}:${m[6]||'00'}`; } }
        if(!date) continue;
        const ex=clean(g(r,'trade system'));
        out.push({id:'ord_'+ex+'_'+oid, order_id:oid, exch:ex, date, time, ts:`${date}T${time}+05:30`,
          status:clean(g(r,'order status')), terminal:clean(g(r,'terminal')), code:clean(g(r,'s2k id')),
          script:clean(g(r,'script name')), qty:+clean(g(r,'quantity'))||0, rate:+clean(g(r,'rate'))||0,
          side:clean(g(r,'order type')).toUpperCase(), seg:clean(g(r,'segment')),
          reg_mob:clean(g(r,'reco with registered mobile')), reco:clean(g(r,'status')),
          call_ids:clean(g(r,'matching callids')).split(/[^\d]+/).filter(Boolean),
          location:clean(g(r,'location'))});
      }
    });
    return out;
  }

  function handleOrderFile(input){
    const f=input.files[0]; if(!f) return; input.value='';
    if(!canUse()){ toast('Only Admin / Back Office can upload this file','error'); return; }
    if(typeof XLSX==='undefined'){ toast('Excel reader is still loading — please try again in 2 seconds','error'); return; }
    const body=$('pbxv-body');
    body.innerHTML=`<div class="pbx-load"><div class="pbx-spin"></div> Reading <b>${esc(f.name)}</b>…</div>`;
    const reader=new FileReader();
    reader.onload=async e=>{
      await sleep(20);
      try{
        const wb=XLSX.read(new Uint8Array(e.target.result),{type:'array',raw:true,cellDates:true});
        const list=parseOrderFile(wb);
        if(!list.length){ body.innerHTML='<div class="pbx-err">❌ No orders found in this file. Please upload the broker’s order-call reconciliation file (it must have <b>Order Id</b>, <b>S2K Id</b> and <b>Order Time</b> columns).</div>'; return; }
        body.innerHTML=`<div class="pbx-load"><div class="pbx-spin"></div> Saving ${nf(list.length)} orders…</div>`;
        await window.waitForFdb(8000);
        if(!window.fdb) throw new Error('Could not connect to the server — please check the internet');
        const u=cur(), now=new Date().toISOString();
        list.forEach(o=>{ o.uploaded_by=u?u.name:''; o.uploaded_at=now; });
        const up=await upsertArch(OKEY, list, mergeOrders);   // same order = update (naya broker status), naya = add
        const dates=[...new Set(list.map(o=>o.date))].sort();
        $('pbxv-date').value=dates[dates.length-1];
        toast(`✅ Orders saved for ${dates.map(d=>fmtDate(d)).join(', ')} — ${nf(up.added)} new, ${nf(up.updated)} already saved (updated).`,'success');
        dropArch(OKEY);
        runOrders(false, true);
      }catch(err){ console.log(err); body.innerHTML='<div class="pbx-err">❌ Could not save the file: '+esc(err.message||err)+'</div>'; }
    };
    reader.onerror=()=>{ body.innerHTML='<div class="pbx-err">❌ Could not open this file.</div>'; };
    reader.readAsArrayBuffer(f);
  }

  async function runOrders(quiet, fresh){
    const date=$('pbxv-date').value; if(!date) return;
    const body=$('pbxv-body');
    if(quiet!==true) body.innerHTML='<div class="pbx-load"><div class="pbx-spin"></div> Loading orders and PBX calls…</div>';
    try{
      const m=date.slice(0,7);
      const [idx, list] = await Promise.all([getMonth(m,true), loadArch(OKEY,m,onArchUpdate,{fresh:!!fresh}), loadFamily().catch(()=>[])]);
      if(!rmMapLoaded) await Promise.race([loadRmMap(), sleep(1500)]);
      const byCode={}; (DB.get('eq_clients')||[]).forEach(c=>{ if(c.code) byCode[normCode(c.code)]=c; });
      const dayList=mergeOrders((list||[]).filter(o=>o.date===date));   // purana double ho to bhi ek hi baar gino
      if(canUse() && !cleaned[m] && mergeOrders(list||[]).removed) autoCleanMonth(m).then(ok=>{ if(ok){ dropArch(OKEY); dropArch(KEY); runOrders(true,true); } });
      oRows=dayList.map(o=>{
        const c=byCode[normCode(o.code)]||null;
        return {...o, cid:c?c.id:'', name:c?(c.name||'—'):'', mobile:c?(c.mobile||''):'', rm:c?(c.rm||'—'):'—', v:orderVerdict(o,c,idx)};
      }).filter(r=>!isExcl(r.rm) && (!myRm() || sameRm(r.rm,myRm())));
      const cov=idx.cov[date];
      $('pbxv-cov').innerHTML =
        (dayList.length ? '' : `<div class="pbx-cov warn">⚠️ No order-call file has been uploaded for this day.${canUse()?' Use <b>⬆️ Upload order-call file</b>.':''}</div>`) +
        (cov ? `<div class="pbx-cov">📞 PBX file for this day covers <b>${cov.from.slice(0,5)} – ${cov.to.slice(0,5)}</b> · ${nf(cov.calls)} calls${cov.to<FULL_DAY_AFTER?' <span style="color:#b45309;font-weight:700">· Not the full day — later orders show ❔</span>':''}</div>`
             : '<div class="pbx-cov warn">⚠️ No PBX call file has been uploaded for this day. Please use <b>📞 PBX Import</b> first.</div>');
      const sel=$('pbxv-rm'), keep=sel.value;
      const rms=[...new Set(oRows.map(r=>r.rm).filter(Boolean))].sort();
      sel.innerHTML='<option value="">All RMs</option>'+rms.map(r=>`<option ${r===keep?'selected':''}>${esc(r)}</option>`).join('');
      renderOrders();
    }catch(e){ body.innerHTML='<div class="pbx-err">Could not load: '+esc(e.message||e)+'</div>'; }
  }

  function orderFilter(){
    const fr=myRm() || $('pbxv-rm').value, fk=$('pbxv-k').value, ex=$('pbxv-exec').checked;
    return oRows.filter(r=>(!fr||r.rm===fr) && (!ex||isExec(r)) && (!fk || (fk==='nonreco'?isNonReco(r):r.v.k===fk)));
  }
  const ordTxt = r => `${r.side==='B'?'Buy':r.side==='S'?'Sell':esc(r.side)} ${esc(r.script)} · ${nf(r.qty)} @ ${r.rate}`;
  // Order ke aas-paas ki calls: pehle wali aakhri 2 + baad wali pehli 1 (baaki "+N more")
  function callsHtml(r){
    const calls=r.v.calls||[]; if(!calls.length) return '—';
    const ids=new Set(r.call_ids||[]), ot=toSec(r.time);
    const before=calls.filter(e=>toSec(e.time)<=ot+60), after=calls.filter(e=>toSec(e.time)>ot+60);
    const pick=before.slice(-2).concat(after.slice(0,1));
    calls.forEach(e=>{ if(ids.has(String(e.call_id)) && !pick.includes(e)) pick.push(e); });   // broker wali call hamesha dikhao
    pick.sort((a,b)=>String(a.time).localeCompare(String(b.time)));
    const more=calls.length-pick.length;
    return pick.map(e=>callLine(e, toSec(e.time)>ot+60?';opacity:.75':'')+(ids.has(String(e.call_id))?' <b title="Broker matched this call to the order" style="color:#b45309">★</b>':'')).join('<br>')
      + (more>0?`<br><small style="color:#64748b" title="${esc(calls.filter(e=>!pick.includes(e)).map(e=>`${(e.time||'').slice(0,5)} ${agentName(e)} ${e.dur||''} ${e.status}`).join('\n'))}">+${more} more call(s) that day</small>`:'');
  }
  function renderOrders(){
    const body=$('pbxv-body'); if(!body) return;
    const date=$('pbxv-date').value, me=myRm(), fr=me||$('pbxv-rm').value;
    const ex=$('pbxv-exec').checked;
    const base=oRows.filter(r=>!ex||isExec(r));
    const sum={};
    base.forEach(r=>{ const s=sum[r.rm]=sum[r.rm]||{n:0,ok:0,fam:0,try:0,after:0,bad:0,late:0,none:0,nr:0,cl:new Set()}; s.n++; s[r.v.k]++; if(isNonReco(r)) s.nr++; s.cl.add(r.code); });
    const names=Object.keys(sum).sort((a,b)=>(a==='—')-(b==='—')||a.localeCompare(b));
    const T={n:0,ok:0,fam:0,try:0,after:0,bad:0,late:0,nr:0,cl:new Set()};
    names.forEach(n=>{ const s=sum[n]; ['n','ok','fam','try','after','bad','nr'].forEach(k=>T[k]+=s[k]); T.late+=s.late+s.none; s.cl.forEach(c=>T.cl.add(c)); });
    const tot=base.length, okN=base.filter(r=>r.v.k==='ok').length, badN=base.filter(r=>r.v.k==='bad').length, aftN=base.filter(r=>r.v.k==='after').length, nrN=base.filter(isNonReco).length;
    let h=`<div class="pbx-stats" style="margin-top:4px">
        ${stat(tot,'Orders','#0f1f3d')}${stat(okN,'✅ Call before order','#0f7a45')}${stat(base.filter(r=>r.v.k==='fam').length,'👪 Family call before','#6d28d9')}${stat(aftN,'⏱️ Call only after','#6d28d9')}${stat(badN,'❌ No call with client','#b91c1c')}${stat(nrN,'⚠️ Broker: Non Reconciled','#c2600a')}
      </div>
      <div class="pbx-h">👤 RM summary — ${fmtDate(date)} <small>${me?'Your clients’ orders only':'Grouped by the client’s RM · Click a row to see only that RM'}</small></div>
      <div class="pbx-box" style="margin-bottom:6px"><table class="pbx-tbl"><thead><tr>
      <th>RM</th><th class="num">Orders</th><th class="num">Clients</th><th class="num">✅ Call before</th><th class="num">👪 Family before</th><th class="num">🟠 Missed only</th><th class="num">⏱️ Call after</th><th class="num">❌ No call</th><th class="num">❔ Cannot verify</th><th class="num">⚠️ Broker non-reco</th></tr></thead><tbody>`+
      (names.length ? names.map(n=>{ const s=sum[n]; const pct=s.n?Math.round(100*s.bad/s.n):0;
        const trOpen = me ? '<tr>' : `<tr style="cursor:pointer;${fr===n?'background:#eef6ff':''}" onclick="document.getElementById('pbxv-rm').value='${esc(n).replace(/'/g,"\\'")}';PBX.renderVerify()">`;
        return `${trOpen}<td><b>${esc(n)}</b></td><td class="num">${s.n}</td><td class="num">${s.cl.size}</td><td class="num" style="color:#0f7a45;font-weight:700">${s.ok}</td><td class="num" style="color:#6d28d9;font-weight:700">${s.fam}</td><td class="num" style="color:#b45309">${s.try}</td>
          <td class="num" style="color:#0369a1">${s.after}</td><td class="num" style="${s.bad?'background:#fee2e2;color:#b91c1c;font-weight:800':''}">${s.bad}${s.bad?` <small>(${pct}%)</small>`:''}</td>
          <td class="num" style="color:#64748b">${s.late+s.none}</td><td class="num" style="${s.nr?'color:#c2600a;font-weight:700':''}">${s.nr}</td></tr>`; }).join('')
      : '<tr><td colspan="10" class="pbx-empty">No orders for this day</td></tr>')+`</tbody>${names.length>1?`<tfoot><tr><td>TOTAL</td><td class="num">${nf(T.n)}</td><td class="num">${nf(T.cl.size)}</td><td class="num">${nf(T.ok)}</td><td class="num">${nf(T.fam)}</td><td class="num">${nf(T.try)}</td><td class="num">${nf(T.after)}</td><td class="num">${nf(T.bad)}${T.n&&T.bad?` <small>(${Math.round(100*T.bad/T.n)}%)</small>`:''}</td><td class="num">${nf(T.late)}</td><td class="num">${nf(T.nr)}</td></tr></tfoot>`:''}</table></div>`;
    const ord={bad:0,after:1,try:2,late:3,none:4,fam:5,ok:6};
    const list=orderFilter().sort((a,b)=>(ord[a.v.k]-ord[b.v.k]) || String(a.time).localeCompare(String(b.time)));
    h+=`<div class="pbx-h">📋 Orders (${list.length})${(fr&&!me)?` <small>RM: <b>${esc(fr)}</b> · <a href="#" style="color:var(--teal)" onclick="event.preventDefault();document.getElementById('pbxv-rm').value='';PBX.renderVerify()">show all</a></small>`:''} <small>★ = call the broker matched to this order</small></div>
      <div class="pbx-box scroll" style="max-height:52vh"><table class="pbx-tbl"><thead><tr>
      <th>Result</th><th>Order time</th><th>Client</th><th>RM</th><th>Order</th><th>Order status</th><th>Broker check</th><th>PBX calls around the order</th></tr></thead><tbody>`+
      (list.length ? list.map(r=>{ const vi=OI[r.v.k];
        const gap = (r.v.k==='ok'||r.v.k==='fam') ? (r.v.gap>0?`${gapTxt(r.v.gap)} before`:'at order time') : r.v.k==='after' ? `${gapTxt(r.v.gap)} after` : '';
        const nr=isNonReco(r), mobNo=/^no$/i.test(r.reg_mob);
        return `<tr style="background:${vi.bg}">
          <td style="white-space:nowrap;color:${vi.col};font-weight:700">${vi.ic||'—'} ${vi.lbl}${gap?`<br><small style="font-weight:600;color:#64748b">${gap}</small>`:''}${famCell('orders', r.cid, r.id, r.v)}</td>
          <td style="white-space:nowrap">${esc((r.time||'').slice(0,5))}</td>
          <td>${r.cid?`<a href="#" onclick="event.preventDefault();viewClient('${r.cid}','equity')" style="color:var(--navy);font-weight:700">${esc(r.name)}</a>`:'<i style="color:#64748b">Not in CRM</i>'}<br><small style="color:#64748b">${esc(r.code)}${r.mobile?' · '+esc(r.mobile):''}</small></td>
          <td><b>${esc(r.rm)}</b></td>
          <td>${ordTxt(r)}<br><small style="color:#64748b">${esc(r.exch)} · ${esc(r.terminal)}</small></td>
          <td>${esc(r.status)}</td>
          <td style="white-space:nowrap"><span class="pbx-pill ${nr?'pbx-no':'pbx-ok'}">${esc(r.reco||'—')}</span>${mobNo?'<br><small style="color:#c2600a;font-weight:700">Call not from registered mobile</small>':''}</td>
          <td>${callsHtml(r)}</td></tr>`; }).join('')
      : '<tr><td colspan="8" class="pbx-empty">No orders</td></tr>')+`</tbody></table></div>`;
    body.innerHTML=h;
  }
  function exportOrders(){
    const date=$('pbxv-date').value; const list=orderFilter();
    const byLbl={}; Object.values(OI).forEach(v=>{ byLbl[v.lbl]=v.xl; });
    dnXlsx('Orders_vs_Calls_'+date+'.xlsx','Orders vs PBX Calls — '+fmtDate(date),
      [{header:'Result',width:28,color:v=>byLbl[v]||null},{header:'Gap',width:12},{header:'Order Time',width:10},{header:'Client',width:26},{header:'Code',width:11},{header:'RM',width:12},{header:'Buy/Sell',width:8},{header:'Script',width:22},{header:'Qty',width:8},{header:'Rate',width:10},{header:'Order Status',width:14},{header:'Exchange',width:11},{header:'Terminal',width:12},{header:'Broker Reco',width:16},{header:'Registered Mobile',width:10},{header:'Broker Call IDs',width:22},{header:'PBX Calls',width:55}],
      list.map(r=>[OI[r.v.k].lbl, (r.v.k==='ok'||r.v.k==='fam')?(r.v.gap>0?gapTxt(r.v.gap)+' before':'at order time'):r.v.k==='after'?gapTxt(r.v.gap)+' after':'',
        (r.time||'').slice(0,5), r.name||'Not in CRM', r.code, r.rm, r.side==='B'?'Buy':r.side==='S'?'Sell':r.side, r.script, r.qty, r.rate, r.status, r.exch, r.terminal, r.reco, r.reg_mob, (r.call_ids||[]).join(', '),
        (r.v.calls||[]).map(e=>`${(e.time||'').slice(0,5)} ${e.dir} ${agentName(e)} ${e.dur||''} ${e.status}`).join(' | ')]));
  }

  /* ── 👪 Family link UI ─────────────────────────────────────────────────── */
  const surKey = n => { const w=String(n||'').toUpperCase().replace(/[^A-Z ]/g,' ').trim().split(/\s+/); const l=w[w.length-1]||''; return l.length<3 ? '' : l[0]+l.slice(1).replace(/[AEIOUY]/g,''); };   // AGARWAL = AGRAWAL
  const canUnlink = l => canUse() || sameRm(l.by, (cur()||{}).name);
  // Result cell ke neeche: ❌/🟠/❔/⏱️ → "Talked to family?"; 👪 → kisse baat hui + unlink
  function famCell(tab, cid, rowId, v){
    if(!cid || !canSee()) return '';
    if(v.k==='fam'){
      const fc=(v.calls||[]).filter(e=>e._via);
      const via=[...new Set(fc.map(e=>e._via))].join(', ');
      const why=fc.length ? famWhy(cid, fc[0]) : '';
      const ids=new Set(), nums=new Set();
      fc.forEach(e=>{ (e.client_keys||[]).forEach(k=>{ if(k.startsWith('equity|')) ids.add(k.slice(7)); }); if(e.mobile) nums.add(e.mobile); });
      const links=famLinks.filter(l=>(l.a===cid && (ids.has(l.b)||nums.has(l.num))) || (l.b===cid && ids.has(l.a)));
      const un=links.filter(canUnlink).map(l=>`<button class="pbx-link" style="padding:0 4px;color:#b91c1c" title="Remove this family link" onclick="PBX.famUnlink('${esc(l.id)}')">✕ unlink</button>`).join('');
      return `<br><small style="font-weight:600;color:#6d28d9;white-space:normal">with ${esc(via)} <span style="color:#64748b;font-weight:500">(${esc(why)})</span></small>${un}`;
    }
    if(['bad','try','late','after'].includes(v.k)) return `<br><button class="pbx-link" style="padding:2px 0" onclick="PBX.famPick('${tab}','${esc(rowId)}')">👪 Talked to family?</button>`;
    return '';
  }
  let famCtx=null;
  function ensureFamModal(){
    if($('pbxFamModal')) return;
    const d=document.createElement('div');
    d.className='modal-overlay'; d.id='pbxFamModal'; d.style.zIndex='100000';
    d.onclick=e=>{ if(e.target===d) closeModal('pbxFamModal'); };
    d.innerHTML=`
    <div class="modal" style="width:min(860px,95vw);max-width:95vw">
      <div class="modal-hdr"><h3 id="pbxf-title">👪 Family call</h3><button class="modal-close" onclick="closeModal('pbxFamModal')">×</button></div>
      <div class="modal-body">
        <div class="pbx-note" style="background:#f5f3ff;border-color:#ddd6fe;color:#4c1d95">👪 <span>Pick the PBX call where the RM spoke to a <b>family member</b> about this account. From now on, calls with that person (or number) will also count for this client — today and in future. The result shows as <b>“👪 via family”</b>, separate from ✅.</span></div>
        <div class="pbx-toolbar"><input id="pbxf-q" placeholder="🔍 Search name, number or RM…" style="flex:1;min-width:220px" oninput="PBX._famList()"></div>
        <div class="pbx-box scroll" style="max-height:42vh" id="pbxf-list"></div>
        <div class="pbx-h" style="margin-top:14px">📱 Or enter the family member’s mobile number</div>
        <div class="pbx-toolbar"><input id="pbxf-num" placeholder="10-digit mobile" maxlength="14" style="width:200px"><button class="btn btn-teal" style="padding:6px 14px" onclick="PBX.famSaveNum()">Save number</button></div>
      </div>
      <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal('pbxFamModal')">Cancel</button></div>
    </div>`;
    document.body.appendChild(d);
  }
  function famPick(tab, rowId){
    const r = tab==='orders' ? oRows.find(x=>x.id===rowId) : vRows.find(x=>x.id===rowId && x.seg==='equity');
    if(!r) return;
    const cid = tab==='orders' ? r.cid : r.id, c=eqById()[cid];
    if(!c){ toast('This client is not in Equity Clients','error'); return; }
    const date=$('pbxv-date').value, idx=idxFor(date);
    if(!idx || !idx.cov[date]){ toast('No PBX file for this day — upload the PBX calls first','error'); return; }
    famCtx={tab, cid, c, date, rm:r.rm, maxSec: tab==='orders' ? toSec(r.time)+60 : null};
    ensureFamModal();
    $('pbxf-title').textContent=`👪 Family call — ${c.name||c.code}`;
    $('pbxf-q').value=''; $('pbxf-num').value='';
    $('pbxFamModal').classList.add('open');
    famList();
  }
  function famList(){
    if(!famCtx) return;
    const {cid,c,date,rm,maxSec}=famCtx, idx=idxFor(date), eq=eqById();
    const own=new Set(lookupCalls(idx,'equity',c,date).map(e=>e.id));
    const sk=surKey(c.name), q=($('pbxf-q').value||'').trim().toLowerCase();
    const rows=[];
    idx.entries.forEach(e=>{
      if(e.date!==date || isSys(e) || !isConS(e.status) || own.has(e.id)) return;
      if(maxSec!=null && toSec(e.time)>maxSec) return;
      const cl=(e.client_keys||[]).filter(k=>k.startsWith('equity|')).map(k=>eq[k.slice(7)]).filter(x=>x && x.id!==cid);
      const ag=agentName(e);
      const sameSur = sk && cl.some(x=>surKey(x.name)===sk);
      const sameRmCall = sameRm(ag,rm) || cl.some(x=>sameRm(x.rm,rm));
      const txt=(cl.map(x=>x.name+' '+x.code).join(' ')+' '+(e.number||'')+' '+ag).toLowerCase();
      if(q && !txt.includes(q)) return;
      rows.push({e, cl, ag, score:(sameSur?2:0)+(sameRmCall?1:0), sameSur});
    });
    rows.sort((a,b)=>b.score-a.score || String(a.e.time).localeCompare(String(b.e.time)));
    const shown=rows.slice(0,150);
    $('pbxf-list').innerHTML = shown.length ? `<table class="pbx-tbl"><thead><tr><th>Time</th><th>RM / line</th><th>Spoke to</th><th>Duration</th><th></th></tr></thead><tbody>`+
      shown.map(x=>`<tr${x.sameSur?' style="background:#faf5ff"':''}><td style="white-space:nowrap">${esc((x.e.time||'').slice(0,5))} ${x.e.dir==='Incoming'?'⬇️':'⬆️'}</td><td>${esc(x.ag)}</td>
        <td>${x.cl.length ? x.cl.map(k=>`<b>${esc(k.name)}</b> <small style="color:#64748b">${esc(k.code||'')} · ${esc(k.rm||'')}</small>`).join('<br>') : `<i style="color:#64748b">Not in CRM</i>`}<br><small style="color:#64748b">${esc(x.e.number||'')}</small>${x.sameSur?' <span class="pbx-tag" style="background:#ede9fe;color:#6d28d9">⭐ same surname</span>':''}</td>
        <td style="white-space:nowrap">${esc(x.e.dur||'')}</td><td><button class="btn btn-teal" style="padding:4px 12px;font-size:.76rem" onclick="PBX.famSave('${esc(x.e.id)}')">This is family</button></td></tr>`).join('')+`</tbody></table>`
      + (rows.length>shown.length?`<div class="pbx-more">Showing 150 of ${nf(rows.length)} — use search to narrow down</div>`:'')
      : `<div class="pbx-empty">No connected PBX calls ${maxSec!=null?'before this order ':''}on this day${q?' match your search':''}.</div>`;
  }
  async function famAdd(newLinks, label){
    try{
      const u=cur(), now=new Date().toISOString();
      newLinks.forEach((l,i)=>{ l.id='fl'+Date.now().toString(36)+i; l.by=u?u.name:''; l.at=now; l.date=famCtx.date; });
      await saveFamily(links=>{
        const has=l=>links.some(x=>(x.a===l.a && x.b===l.b && l.b) || (x.a===l.b && x.b===l.a && l.b) || (x.a===l.a && x.num===l.num && l.num));
        return links.concat(newLinks.filter(l=>!has(l)));
      });
      closeModal('pbxFamModal');
      toast(`👪 Family link saved — ${label}`,'success');
      runVerify(true);
      decorateSoon('eq-table','equity');
    }catch(e){ toast('Could not save: '+(e.message||e),'error'); }
  }
  function famSave(eid){
    if(!famCtx) return;
    const e=idxFor(famCtx.date).entries.find(x=>x.id===eid); if(!e) return;
    const ids=(e.client_keys||[]).filter(k=>k.startsWith('equity|')).map(k=>k.slice(7)).filter(id=>id!==famCtx.cid);
    const eq=eqById();
    if(ids.length) famAdd(ids.map(id=>({a:famCtx.cid, b:id})), `${famCtx.c.name} ↔ ${ids.map(id=>(eq[id]||{}).name||id).join(', ')}`);
    else if(e.mobile) famAdd([{a:famCtx.cid, num:e.mobile}], `${famCtx.c.name} ↔ ${e.mobile}`);
    else toast('This call has no client or mobile number to link','error');
  }
  function famSaveNum(){
    if(!famCtx) return;
    const n=mob10($('pbxf-num').value);
    if(!n){ toast('Please enter a valid 10-digit mobile number','error'); return; }
    famAdd([{a:famCtx.cid, num:n}], `${famCtx.c.name} ↔ ${n}`);
  }
  async function famUnlink(id){
    const l=famLinks.find(x=>x.id===id); if(!l) return;
    if(!canUnlink(l)){ toast('Only Admin or the person who linked it can remove this','error'); return; }
    if(!confirm('Remove this family link? Calls with that family member will no longer count for this client.')) return;
    try{ await saveFamily(links=>links.filter(x=>x.id!==id)); toast('Family link removed','success'); runVerify(true); decorateSoon('eq-table','equity'); }
    catch(e){ toast('Could not remove: '+(e.message||e),'error'); }
  }

  // viewClient (dninvest-app-1.js) ko wrap karke PBX section jodte hain —
  // app-1.js me koi badlav nahi chahiye.
  function hookViewClient(){
    if(typeof window.viewClient!=='function' || window.viewClient.__pbx) return false;
    const orig=window.viewClient;
    const wrapped=function(id,seg){
      const r=orig.apply(this,arguments);
      try{
        const body=$('viewModalBody');
        if(body && (seg==='equity'||seg==='mf')){
          const box=document.createElement('div'); box.id='pbxHistBox'; box.style.marginTop='12px';
          const anchor=$('oldCallsBox');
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
          openVerify,runVerify,renderVerify,exportVerify,setTab,handleOrderFile,
          famPick,famSave,famSaveNum,famUnlink,_famList:famList,
          _pick:()=>$('pbx-file').click(),
          _tab:t=>{ pvTab=t; pvAll=false; renderList(); },
          _all:()=>{ pvAll=true; renderList(); },
          _parseRow:parseRow,_verify:verify,_getMonth:getMonth,_decorate:decorate};
})();
