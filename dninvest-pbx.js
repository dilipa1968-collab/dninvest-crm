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

   v11 (17-Dec-2026): 👪 FAMILY — CRM call log se
   • RM call log karte waqt (Log Call popup / client form ka call section,
     sirf Equity) "👪 Spoke to a family member" tick karke member chunta hai
     → call_logs entry me fam_id / fam_name / fam_mobile save hota hai
     (dninvest-app-1.js).
   • Call Verification ke "Call logs vs PBX" tab me: client se direct call
     nahi mili par us din us family member (ya number) se connected PBX call
     mili → "👪 Verified via family member" (alag status, ✅ me mix nahi).
   • Orders tab me koi badlav NAHI.

   v18 (31-Dec-2026, Dilip): 🏦 MF INVESTORS bhi voice logger se match
   • MF Investors table ke Last Call me ✅👪🟠❌❔ icon + "📞 PBX Status" filter.
   • Call Verification me Equity / MF / dono chuno. MF client apne MF RM ke naam me.
   • Match: mobile / alt mobile, aur usi PAN wale Equity client ka code + number.
   • Megha / Anjali (mobile se call) MF me bhi nahi gini jaati.
   • 9204795300 = MF mobile, Megha + doosre MF RM SAB isi se call karte hain. Call kiski: us din
     client ki call log karne wala → warna import me chuna RM → warna client ka MF RM (jiski apni PBX line nahi) → warna
     Megha (default). Naya MF RM apne-aap judta hai, code me naam nahi likhna. (sharedAgent)
   • MF ki call kaunsi maani jaye (Dilip) — mfCallOk():
       Equity RM = MF RM  → Equity wali call hi MF ki bhi call (✅)
       RM alag            → sirf MF RM ki line se, ya Megha 9204795300 se gayi call
     Yahi niyam PBX Import me MF ki Last Call Date badalne par bhi lagta hai.
     🔁 = call kisi DOOSRE RM ne ki (jaise Equity RM Bharat, MF RM Megha).
     📱 = Megha / Anjali ne CRM me khud call log ki (mobile call — PBX me nahi aati).

   v17: limit = desk phone (TRUNK) 20 sec, click-to-call (1600_S2KID) 60 sec.
   v13 (17-Dec-2026): ⚡ SHORT ATTEMPT POPUP
   • Xtend file se ring ka samay = Call End − Call Start (ring_sec) save hota
     hai (failed / missed call me talk duration 0 hota hai, par ring time
     isi se pata chalta hai).
   • Call log hai, PBX me sirf missed / failed OUTGOING attempt mila aur har
     attempt 15 sec se kam chala → "⚡ Attempt lasted only 3s — not tried again".
     NOTE: ye talk time NAHI hai (VLS ka "0 sec" talk time hai) — ye
     Call End − Call Start = koshish ka kul samay (click-to-call me RM ka
     phone + client ko dial dono shamil).
   • RM ko popup (aaj + kal ki PBX file se, har 10 min check): kis client ko
     itni chhoti ring di aur dobara try nahi kiya. "OK" ke baad wahi line
     dobara nahi aati (localStorage).
   ═══════════════════════════════════════════════════════════════════════════ */
window.PBX = (function(){
  const KEY = 'pbx_calls';
  const PREVIEW_ROWS = 150;
  // 16-Dec-2026 (Dilip): Megha + Anjali back office hain, unki calls mobile se
  // hoti hain — Call Verification me inhe bilkul nahi ginna.
  // 2-Jan-2027 (Dilip): MF RM = Megha + Rajni, Anjali = back office. Megha aur Rajni MF mobile 9204795300 se call karti hain,
  // jo 1-Jan-2027 se record ho raha hai → us din se dono gine jaate hain, aur call USI ki jisne CRM me log ki (client ka RM koi bhi ho).
  const VERIFY_EXCLUDE = ['MEGHA','RAJNI','ANJALI'], BACK_OFF=['ANJALI'], TEAM_FROM='2027-01-01';
  // Anjali ka mobile ALAG hai aur record nahi hota → uski call kabhi verify nahi hoti, MF mobile ki call bhi uski nahi.
  const first1 = n => String(n||'').trim().toUpperCase().split(/\s+/)[0];
  const isTeam = n => VERIFY_EXCLUDE.includes(first1(n)) && !BACK_OFF.includes(first1(n));
  const teamBy = l => l && isTeam(l.by) && String(l.date)>=TEAM_FROM ? String(l.by).trim() : '';
  // 31-Dec-2026 (Dilip): Megha ka mobile 9204795300 ab voice logger me hai → jis din uski line pehli
  // baar PBX file me aaye, USKE AGLE DIN se wo baaki RM ki tarah gini jaati hai (pehle din aadha data hota hai).
  // Tareekh ke bina = "kabhi nahi ginna hai" (abhi sirf Anjali).
  const LATE_LINE = {MEGHA:{num:'4795300', from:'2026-12-31'}};
  function lineSince(N){ let s=''; Object.values(monthCache).forEach(c=>{ const d=c.idx.since&&c.idx.since[N]; if(d && (!s||d<s)) s=d; }); return s; }
  const isExcl = (n, date) => {
    const N=first1(n); if(BACK_OFF.includes(N)) return true;
    if(!VERIFY_EXCLUDE.includes(N) || !date || String(date)>=TEAM_FROM) return false;      // neeche: sirf December 2026 tak
    if(N==='RAJNI') return true;
    const s=lineSince(N);
    return !s || (!!date && String(date)<=s);
  };
  // ── MF mobile (shared) ──
  const SHARED_NUM='4795300';
  const isShared = e => !!e && [e.trunk,e.agent,e.line].some(x=>lineNum7(x)===SHARED_NUM);
  let _shAt=0, _shLog={}, _shMob={}, _shOwn=new Set(), _shSince={}, _shEq={};
  function sharedIdx(){
    if(Date.now()-_shAt<5000) return; _shAt=Date.now(); _shLog={}; _shMob={}; _shSince={};
    const seen={}, add=l=>{ if(!l||!l.client_id||!l.by||l.seg==='lead'||seen[l.id]) return; seen[l.id]=1; const k=l.client_id+'|'+l.date; (_shLog[k]=_shLog[k]||[]).push(l); };
    (DB.get('call_logs')||[]).forEach(add);
    Object.keys(archMem).forEach(k=>{ if(k.startsWith('call_logs|')) (archMem[k].data||[]).forEach(add); });
    (DB.get('mf_clients')||[]).forEach(c=>[c.mobile,c.alt_mobile].forEach(m=>{ m=mob10(m); if(m) (_shMob[m]=_shMob[m]||[]).push(c); }));
    _shEq={}; (DB.get('eq_clients')||[]).forEach(c=>[c.mobile,c.alt_mobile].forEach(m=>{ m=mob10(m); if(m) (_shEq[m]=_shEq[m]||[]).push(c.id); }));
    _shOwn=new Set(Object.values(DEFAULT_LINES).concat(Object.keys(rmMap).filter(k=>lineNum7(k)!==SHARED_NUM).map(k=>rmMap[k])).map(n=>String(n||'').trim().toUpperCase()).filter(n=>n && !isTeam(n)));
    Object.values(monthCache).forEach(c=>(c.idx.shared||[]).forEach(e=>{ const n=sharedLogger(e).toUpperCase(); if(n && isConS(e.status) && (!_shSince[n]||e.date<_shSince[n])) _shSince[n]=e.date; }));
  }
  const sharedSince = N => { sharedIdx(); return _shSince[N]||''; };
  const sharedCl = e => { const m={}; (e.client_keys||[]).forEach(k=>{ if(k.startsWith('mf|')){ const c=mfById()[k.slice(3)]; if(c) m[c.id]=c; } }); (_shMob[e.mobile]||[]).forEach(c=>m[c.id]=c); return Object.values(m); };
  // us din jisne log ki; kai log ho to call ke samay ke sabse paas wala
  function sharedLogger(e){
    const ids=new Set((e.client_keys||[]).map(k=>k.slice(k.indexOf('|')+1)).concat(sharedCl(e).map(c=>c.id), String(e.date)>=TEAM_FROM&&_shEq[e.mobile]||[]));
    const at=new Date(e.date+'T'+(e.time||'12:00:00')+'+05:30'), gap=l=>Math.abs(new Date(l.ts||0)-at);
    const L=[].concat(...[...ids].map(id=>_shLog[id+'|'+e.date]||[])).filter(l=>!_shOwn.has(String(l.by).trim().toUpperCase()) && !BACK_OFF.includes(first1(l.by))).sort((a,b)=>gap(a)-gap(b))[0];
    return L ? String(L.by).trim() : '';
  }
  function sharedAgent(e){
    sharedIdx();
    const by=sharedLogger(e); if(by) return by;                // (jiski apni line hai — Raju, Puja … — wo is phone se nahi karta)
    if(e.by && !isLine(e.by) && !sameRm(e.by,'Megha')) return e.by;      // import me khud chuna hua RM
    const users=DB.get('users')||[];
    const rm=sharedCl(e).map(c=>mfRm(c.rm)).find(r=>r && users.some(u=>sameRm(u.name,r)) && (String(e.date)>=TEAM_FROM ? isTeam(r) : !_shOwn.has(r.toUpperCase())));
    return rm || canonUser('Megha');                            // default: Megha
  }
  // PBX agent ka naam alag, CRM me RM alag — same insaan (YOGENDRA = Raju)
  const DEFAULT_ALIAS = {YOGENDRA:'Raju'};
  // 18-Dec-2026 (Dilip): TRUNK1 / TRUNK2 naam DONO office me hain → RM line ke
  // PHONE NUMBER (aakhri 7 digit) se pehchano, TRUNK naam se nahi.
  const DEFAULT_LINES = {'2320382':'Rohit', '2420403':'Riya', '2423015':'Khokhan', '2320019':'Puja',
    '2320903':'Raju', '4329341':'Raju', '2320547':'Bharat', '4037380':'Puja'};   // 1-Jan-2027: 06572320903, 7004329341, 06572320547, 06574037380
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
  // 2-Jan-2027: voice logger dial kiye number ke shuru ke ank kha jaata hai (8709568091 → 709568091 / 9568091).
  // Aakhri 7-9 ank se pehchano — sirf tab jab CRM me us par khatam hone wala EK HI number ho.
  const tailOf = e => { if(e.mobile) return ''; const d=String(e.number||'').replace(/\D/g,''); return d.length>=7 && d.length<=9 && !DEFAULT_LINES[d.slice(-7)] ? d : ''; };
  let _tlAt=0, _tl={};
  function tailFull(t, also){                   // '709568091' → '8709568091' ; pakka na ho to ''
    if(Date.now()-_tlAt>15000){ _tlAt=Date.now(); _tl={};
      const add=m=>{ m=mob10(m); if(m) [7,8,9].forEach(n=>{ const k=m.slice(-n); (_tl[k]=_tl[k]||new Set()).add(m); }); };
      [].concat(DB.get('eq_clients')||[], DB.get('mf_clients')||[], Object.values(DB.get('leads')||{})).forEach(c=>{ if(c){ add(c.mobile); add(c.alt_mobile); } });
      (DB.get('call_logs')||[]).forEach(l=>{ if(l && l.fam_mobile) add(l.fam_mobile); });
    }
    const x=new Set(_tl[t]||[]); if(also) x.add(also);
    return x.size===1 ? [...x][0] : '';
  }
  const normCode = v => String(v==null?'':v).replace(/\s+/g,'').toUpperCase().replace(/^0+(?=\d)/,'');
  const nf = n => (+n||0).toLocaleString('en-IN');
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const $ = id => document.getElementById(id);
  // PBX line: "TRUNK4-06572320547" → "TRUNK4"; POST_TRADE_PLAY = system auto call
  // "TRUNK1-06572320019" → "TRUNK1-2320019" (number saath — dono office ke TRUNK1 alag rahein)
  const lineLabel = t => { t=String(t||'').trim(); if(!t) return ''; if(/post_trade/i.test(t)) return 'POST_TRADE_PLAY'; const m=t.match(/^(TRUNK\s*\d+)/i); if(!m) return t.toUpperCase(); const n=(t.match(/-(\d{6,})/)||[])[1]; return m[1].replace(/\s+/g,'').toUpperCase()+(n?'-'+n.slice(-7):''); };
  const lineNum7 = v => { const m=String(v||'').match(/(\d{7,})/); return m ? m[1].slice(-7) : ''; };
  const isLine = a => !!a && !/^[A-Z][A-Z .]*$/.test(String(a).toUpperCase().trim());   // TRUNK4 = line, BHARAT = naam
  const lineNo = t => { const m=String(t||'').match(/-(\d{6,})/); return m?m[1]:''; };
  const realId = e => /^\d+$/.test(String((e&&e.call_id)||''));
  // post-trade auto call — flag na ho (purana upload) to bhi line se pehchano
  // ☎️ Office ka kaunsa number / line (1-Jan-2027): "TRUNK1-06572320382" → 0657-2320382
  const offNo = e => {
    const src=[e.trunk,e.line,isLine(e.agent)?e.agent:''].map(x=>String(x||'').trim()).filter(Boolean);
    for(const t of src){ const m=t.match(/\d{7,}/g); if(!m) continue;
      const n=m[m.length-1];
      if(n.length===12 && n.startsWith('91')) return n.slice(2);
      if(/^0657\d{7}$/.test(n)) return '0657-'+n.slice(4);
      if(/^657\d{7}$/.test(n)) return '0657-'+n.slice(3);
      return n; }
    return src.some(t=>/s2kid/i.test(t)) ? 'Click-to-call' : (src[0]||'');
  };
  const lineTx = e => { const n=offNo(e); return (n ? ' ☎ '+n : '')+fzTx(e); };
  // SMS (OTP waghera) call nahi hai — pehle save ho chuke bhi mat gino
  const isSms = e => !!e && !e.mobile && !String(e.number||'').trim() && !(+e.dur_sec) && /^unknown$/i.test(e.status||'');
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
.pbx-tbl th{background:#f1f5f9;color:#334155;font-weight:700;text-align:left;padding:8px 9px;white-space:normal;line-height:1.25;vertical-align:bottom}
.pbx-tbl th.num{text-align:right}
/* CRM ka global "tbody td{max-width:180px;nowrap;ellipsis}" PBX tables pe na lage — poora text dikhe */
.pbx-tbl tbody td,.pbx-tbl tfoot td{max-width:none;overflow:visible;text-overflow:clip;white-space:normal;text-transform:none}
.pbx-tbl td.num{white-space:nowrap}
.pbx-box:not(.scroll) .pbx-tbl thead th{position:relative!important;top:auto!important}
.pbx-box.scroll .pbx-tbl thead th{position:sticky;top:0;z-index:1}
.pbx-tbl tfoot td{background:#eef2f7;font-weight:800;color:var(--navy);border-top:2px solid #cbd5e1;padding:8px 10px}
.pbx-clk{cursor:pointer}
.pbx-clk:hover{text-decoration:underline;text-underline-offset:3px;background:#e0f2fe!important}
.pbx-stat.pbx-clk{transition:transform .1s,box-shadow .1s}
.pbx-stat.pbx-clk:hover{text-decoration:none;transform:translateY(-1px);box-shadow:0 4px 12px rgba(15,31,61,.10)}
.pbx-stat.on{outline:2px solid var(--c);outline-offset:-1px}
.pbx-filt{display:inline-flex;gap:6px;align-items:center;background:#eef6ff;border:1px solid #bfdbfe;color:#1e3a8a;border-radius:20px;padding:2px 10px;font-size:.74rem;font-weight:600}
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
    [['pbxImportBtn',ok],['pbxVerifyBtn',see],['mfPbxVerifyBtn',see]].forEach(([id,v])=>{ const b=$(id), want=v?'inline-flex':'none'; if(b && b.style.display!==want) b.style.display=want; });
    ['eq-pbx','mf-pbx'].forEach(id=>{ const f=$(id), want=see?'':'none'; if(f && f.style.display!==want){ f.style.display=want; if(!see && f.value){ f.value=''; } } });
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
            <div class="pbx-step"><div class="ic">3</div><div><div class="tt">Last Call Date is updated</div><div class="tx">Only for <b>connected</b> calls with a newer date. MF: only if the call is by the client’s <b>MF RM</b>, from the MF mobile, or both RMs are the same.</div></div></div>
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

  /* ── 🏢 Do branch (23-Dec-2026, Dilip) ─────────────────────────────────
     Dono office ki PBX / order file alag-alag aati hai → upload ke waqt branch
     chuno; har call / order par br (0 / 1) save hota hai aur Call Verification me
     dono branch ka "Last updated" alag dikhta hai. PBX line / agent → branch yaad
     rehta hai (pbx_settings.data.branch), agli baar apne-aap chuna jaata hai —
     purani (bina br wali) calls bhi isi se branch me bant jaati hain. */
  // Broker group code file me baar-baar aata hai: 437 = Bistupur, 1278 = Sakchi (Dilip, 23-Dec-2026)
  const BR_DEF = ['Bistupur','Sakchi'], BR_CODE = ['437','1278'];
  const BR = {names:BR_DEF.slice(), ag:{}};
  const BR_RX = BR_CODE.map(c=>new RegExp('(^|[^\\d.])'+c+'(?![\\d.])'));   // poora number — 9437… / 437.5 nahi
  const codeIn = t => { t=String(t==null?'':t); const a=BR_RX[0].test(t), b=BR_RX[1].test(t); return a===b ? null : (a?0:1); };
  // Poori file me kitni row me code hai → {br, hit:[437 rows, 1278 rows], rows}
  function scanBr(wb, fname){
    const hit=[0,0]; let rows=0;
    wb.SheetNames.forEach(sn=>XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:'',raw:true}).forEach(r=>{
      const cells=r.filter(x=>!(x instanceof Date) && clean(x)!==''); if(cells.length<3) return;
      rows++; [0,1].forEach(i=>{ if(cells.some(x=>BR_RX[i].test(String(x)))) hit[i]++; });
    }));
    const w=hit[0]>=hit[1]?0:1, l=1-w;
    let br = (hit[w]>=Math.max(1,rows*0.3) && hit[w]>=hit[l]*3) ? w : null;
    if(br===null && !(hit[0]&&hit[1])) br=codeIn(fname);        // file ke naam me code
    return {br, hit, rows, mixed: hit[0]>=rows*0.1 && hit[1]>=rows*0.1 && !!rows};
  }
  const isBr = b => b===0 || b===1;
  const brOf = e => isBr(e.br) ? e.br : isBr(BR.ag[e.agent]) ? BR.ag[e.agent] : isBr(BR.ag[e.line]) ? BR.ag[e.line] : codeIn([e.trunk,e.location,e.terminal].filter(Boolean).join(' | '));
  let pvBr=null, pvBrAuto=null, pvScan=null;
  function detectBr(calls){
    const v=[0,0]; calls.forEach(c=>{ if(!c.system && isBr(BR.ag[c.agent])) v[BR.ag[c.agent]]++; });
    const t=v[0]+v[1]; return t && Math.max(v[0],v[1])/t>=0.8 ? (v[0]>=v[1]?0:1) : null;
  }
  // [branch1, branch2, pata nahi] → {n, from, to, at, by}
  function brStat(list){
    const S=[0,1,2].map(()=>({n:0,from:'',to:'',at:'',by:''}));
    (list||[]).forEach(e=>{
      const b=brOf(e); if(b===null && isSys(e)) return;
      const x=S[b===null?2:b], t=e.time||''; x.n++;
      if(t){ if(!x.from||t<x.from) x.from=t; if(t>x.to) x.to=t; }
      if(e.uploaded_at && String(e.uploaded_at)>x.at){ x.at=String(e.uploaded_at); x.by=e.uploaded_by||''; }
    });
    return S;
  }
  function brHtml(list, what){
    const S=brStat(list);
    const line=(x,nm)=>`🏢 <b>${esc(nm)}</b>: 🕒 ${upStr(x.at,x.by)?'Last updated '+upStr(x.at,x.by):'update time not saved'} <span style="color:#64748b">· ${nf(x.n)} ${what}${what==='calls'&&x.from?` · ${esc(x.from.slice(0,5))} – ${esc(x.to.slice(0,5))}`:''}</span>`;
    const row=h=>`<div style="margin-top:4px;color:#0f1f3d">${h}</div>`;
    let h='';
    if(S[0].n||S[1].n) [0,1].forEach(i=>{ h+=row(S[i].n ? line(S[i],BR.names[i]) : `🏢 <b>${esc(BR.names[i])}</b>: ${S[2].n?'<span style="color:#b45309;font-weight:700">❔ not marked — see below</span>':'<span style="color:#b91c1c;font-weight:700">⚠️ Not uploaded for this day</span>'}`); });
    if(S[2].n) h+=row(line(S[2],'Branch not marked')+(canUse()?' <small style="color:#64748b">— upload the file again and choose the branch</small>':''));
    if(canUse()) h+=`<div style="margin-top:3px"><a href="#" style="font-size:.72rem;color:var(--teal);font-weight:700" onclick="event.preventDefault();PBX._brName()">✏️ Branch names</a></div>`;
    return h;
  }
  async function renameBr(){
    if(!canUse()) return;
    await loadRmMap();
    const a=prompt('Name of the first branch:',BR.names[0]); if(a===null) return;
    const b=prompt('Name of the second branch:',BR.names[1]); if(b===null) return;
    BR.names=[a.trim()||BR_DEF[0], b.trim()||BR_DEF[1]];
    await saveRmMap();
    paintBr();
    const m=$('pbxVerModal'); if(m && m.classList.contains('open')) runVerify(true);
  }
  // do bade button: branch chuno (existing = us din ka pehle se saved data → har branch ka status)
  function brButtons(sel, S, js){
    return [0,1].map(i=>`<button type="button" onclick="${js(i)}" style="flex:1;min-width:200px;text-align:left;cursor:pointer;padding:9px 13px;border-radius:10px;border:2px solid ${sel===i?'#0891b2':'#e2e8f0'};background:${sel===i?'#ecfeff':'#fff'};font-size:.86rem;color:#0f1f3d">
      ${sel===i?'🔘':'⚪'} <b>${esc(BR.names[i])}</b><br><small style="color:${S&&S[i].n?'#0f7a45':'#b45309'}">${S ? (S[i].n?`✅ Already updated ${upStr(S[i].at,S[i].by)}`:'⏳ Not uploaded yet for this day') : ''}</small></button>`).join('');
  }
  function paintBr(){
    const box=$('pbx-br'); if(!box || !parsed) return;
    const d=parsed.calls.map(c=>c.date).sort().pop(), mem=(archMem[KEY+'|'+d.slice(0,7)]||{}).data;
    box.innerHTML=`<div class="pbx-h">🏢 Which branch is this file from? <small>${pvBrAuto!==null&&pvBr===pvBrAuto?(pvScan&&pvScan.br!==null?`✅ Selected automatically — code <b>${BR_CODE[pvBr]}</b> found in the file`:'Selected automatically from the PBX lines / agents'):pvScan&&pvScan.mixed?'⚠️ Both 437 and 1278 were found in this file — please choose':'Please choose'}</small></div><div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px">${brButtons(pvBr, mem?brStat(mem.filter(e=>e.date===d)):null, i=>`PBX._br(${i})`)}</div>`;
  }
  // Order file ke liye popup → 0 / 1 / null (cancel)
  function askBranch(fname, info, S){
    return new Promise(res=>{
      const d=document.createElement('div'); d.className='modal-overlay open'; d.style.zIndex='100000';
      const done=v=>{ d.remove(); delete window.__pbxBrPick; res(v); };
      window.__pbxBrPick=done;
      d.innerHTML=`<div class="modal" style="width:min(560px,96vw)"><div class="modal-hdr"><h3>🏢 Which branch is this file from?</h3><button class="modal-close" onclick="__pbxBrPick(null)">×</button></div>
        <div class="modal-body"><div style="font-size:.82rem;color:#334155;margin-bottom:12px">📄 <b>${esc(fname)}</b><br>${info}</div><div style="display:flex;gap:10px;flex-wrap:wrap">${brButtons(null,S,i=>`__pbxBrPick(${i})`)}</div></div>
        <div class="modal-footer"><button class="btn btn-outline" onclick="__pbxBrPick(null)">Cancel</button></div></div>`;
      document.body.appendChild(d);
    });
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
          const b = (doc.exists && doc.data() && doc.data().data && doc.data().data.branch) || {};
          if(Array.isArray(b.names) && b.names.length===2) BR.names=b.names.map((n,i)=>{ n=String(n||'').trim(); return (!n || /^branch \d$/i.test(n)) ? BR_DEF[i] : n; });
          BR.ag=b.ag||{};
          rmMapLoaded = true;
        }
      }catch(e){ console.log('pbx_settings load err',e); }
      finally{ rmMapPromise=null; }
    })();
    return rmMapPromise;
  }
  async function saveRmMap(){
    try{ if(window.fdb) await fdb.collection('crm_data').doc('pbx_settings').set({data:{rmMap, branch:{names:BR.names, ag:BR.ag}}, updated:new Date().toISOString()},{merge:true}); }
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
      if(/^sms$/i.test(clean(g(r,'data type')))) continue;      // SMS = call nahi
      const dt=parseDT(g(r,'call start time')); if(!dt){ bad++; continue; }
      const dir=/^in/i.test(clean(g(r,'call type'))) ? 'Incoming' : 'Outgoing';
      const num=clean(dir==='Incoming' ? g(r,'caller no') : g(r,'called no')).replace(/\D/g,'');
      const trunk=clean(g(r,'mobile user/trunk')) || clean(g(r,'trunk/ext'));
      const sys=/post_trade/i.test(trunk) || /post_trade/i.test(clean(g(r,'dial api type')));
      const durS=+clean(g(r,'call duration (sec)'))||0;
      const st=clean(g(r,'call status')) || (durS>0?'Connected':'Unknown');
      // ring / poora samay = End − Start (failed / missed me talk 0 hota hai, ring yahi se)
      const en=parseDT(g(r,'call end time'));
      let ring=null;
      if(en){ const a=new Date(dt.date+'T'+dt.time), b=new Date(en.date+'T'+en.time); if(!isNaN(a)&&!isNaN(b)&&b>=a) ring=Math.round((b-a)/1000); }
      out.push({call_id:id, date:dt.date, time:dt.time, dir, number:num, mobile:mob10(num), ring_sec:ring,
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
    Object.keys(chosen).forEach(k=>delete chosen[k]); shPick='';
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
        pvScan=scanBr(wb,file.name);
        pvBr=pvBrAuto = pvScan.br!==null ? pvScan.br : pvScan.mixed ? null : detectBr(calls);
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
    if(ex.ring_sec==null && e.ring_sec!=null) ex.ring_sec=e.ring_sec;     // purani saved call me ring nahi tha — dobara upload se bhar jaata hai
    if(!ex.by && e.by) ex.by=e.by;
    if(e.uploaded_at && String(e.uploaded_at)>String(ex.uploaded_at||'')){ ex.uploaded_at=e.uploaded_at; ex.uploaded_by=e.uploaded_by||''; if(isBr(e.br)) ex.br=e.br; if(e.by && isShared(e)) ex.by=e.by; }   // dobara upload = naya "last updated" time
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
  // 25-Dec-2026 SPEED: file chunte hi (preview dekhte samay) mahine ka saved data le aao, taaki
  // Import dabane par dobara download na ho. Har save index doc ka 'updated' badalta hai —
  // wahi na mile (kisi ne beech me save kiya) to server se taaza padha jaata hai.
  const rawArch={}, rawFlight={};         // 'key|month' → {ver, parts:[json]}
  function prefetchArch(key, month){
    const ck=key+'|'+month;
    if(!rawFlight[ck]) rawFlight[ck]=(async()=>{
      try{
        await window.waitForFdb(8000);
        const col=fdb.collection('crm_data'), x=await col.doc('logarch_'+key+'_index').get(), v=x.exists?(x.data()||{}):{};
        if(rawArch[ck] && rawArch[ck].ver===v.updated) return rawArch[ck];
        const n=(((v.data||{}).months||{})[month]||{}).parts||0;
        const ds=await Promise.all(Array.from({length:n},(_,i)=>col.doc('logarch_'+key+'_'+month+'_p'+(i+1)).get()));
        const parts=ds.map(d=>{ const a=d.exists && d.data() && d.data().data; return Array.isArray(a)?JSON.stringify(a):null; });
        return rawArch[ck]={ver:v.updated, parts};
      }catch(e){ console.log('pbx prefetch err',e); return null; }
      finally{ delete rawFlight[ck]; }
    })();
    return rawFlight[ck];
  }
  async function rewriteArchMonth(key, month, transform){
    const ck=key+'|'+month;
    if(rawFlight[ck]) await rawFlight[ck];
    await window.waitForFdb(8000);
    if(!window.fdb) throw new Error('Could not connect to the server — please check the internet');
    const idxRef=fdb.collection('crm_data').doc('logarch_'+key+'_index');
    const partRef=p=>fdb.collection('crm_data').doc('logarch_'+key+'_'+month+'_p'+p);
    let res={before:0, after:0, written:false}, saved=null, raw=null;
    await fdb.runTransaction(async tx=>{
      saved=null; raw=null;
      const idxDoc=await tx.get(idxRef);
      const idx=(idxDoc.exists && idxDoc.data() && idxDoc.data().data) ? idxDoc.data().data : {};
      const months={...(idx.months||{})};
      const parts=(months[month]||{}).parts||0;
      const all=[];
      const pre=rawArch[ck], ver=idxDoc.exists ? (idxDoc.data()||{}).updated : undefined;
      let oldJson;
      if(pre && ver && pre.ver===ver && pre.parts.length===parts){ oldJson=pre.parts; oldJson.forEach(js=>{ if(js) JSON.parse(js).forEach(x=>all.push(x)); }); }
      else{
        const docs=await Promise.all(Array.from({length:parts},(_,i)=>tx.get(partRef(i+1))));   // saath-saath
        oldJson=docs.map(d=>{ const a=d.exists && d.data() && d.data().data; if(!Array.isArray(a)) return null; const js=JSON.stringify(a); a.forEach(x=>all.push(x)); return js; });
      }
      const list=transform(all);
      res={before:all.length, after:list.length, written:false};
      if(list===null || list.skip) return;                       // kuch badalna nahi
      const packs=[]; let arr=[], size=2;
      list.forEach(e=>{ const sz=jsonBytes(e)+1; if(arr.length && size+sz>ARCH_LIMIT){ packs.push(arr); arr=[]; size=2; } arr.push(e); size+=sz; });
      packs.push(arr);
      const now=new Date().toISOString();
      const newJson=packs.map(a=>JSON.stringify(a));
      packs.forEach((a,i)=>{   // 25-Dec-2026 SPEED: jo part badla hi nahi use dobara upload mat karo
        if(oldJson[i] && oldJson[i]===newJson[i]) return;
        tx.set(partRef(i+1), {data:DB._clean(a), month, part:i+1, count:a.length, updated:now});
      });
      for(let p=packs.length+1;p<=parts;p++) tx.set(partRef(p), {data:[], month, part:p, count:0, updated:now});   // purane extra parts khaali
      months[month]={parts:packs.length, count:list.length};
      tx.set(idxRef, {data:{...idx, months}, updated:now});
      res.written=true; saved=list; raw={ver:now, parts:newJson};
    });
    if(raw) rawArch[ck]=raw;          // doosri branch ki file turant baad aaye to bhi download nahi
    try{ delete DB._archCache[key+'|'+month]; delete DB._archCache[key+'|__idx']; }catch(_){}
    if(saved) seedArch(key, month, saved); else delete archMem[key+'|'+month];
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
      const lists=await Promise.all(months.map(async m=>{
        const pf=prefetchArch(KEY,m), ck=KEY+'|'+m;      // import ke liye abhi se background me
        if(archMem[ck]) return archMem[ck].data;
        const st=await idbGet(ck); if(st && Array.isArray(st.data)) return st.data;
        const r=await pf; return r ? [].concat(...r.parts.map(js=>js?JSON.parse(js):[])) : [];
      }));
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
      if(!c.mobile){ const t=tailOf(c), full=t&&tailFull(t); if(full && !(c.match_by==='code' && !(byMob[full]||[]).some(x=>c.matches.some(y=>y.seg===x.seg&&y.id===x.id)))) c.mobile=full; }   // adhoora number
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
    if(isLine(agent)){                                   // line — pehle fixed number list, phir purani calls se suggestion
      const n=lineNum7(agent); if(n && DEFAULT_LINES[n]) return canonUser(DEFAULT_LINES[n]);
      return lineHint[agent] ? lineHint[agent].name : '';
    }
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
  // ── Clickable numbers (17-Dec-2026): kisi bhi number pe click → neeche ki list me sirf wahi ──
  const jsq = v => String(v==null?'':v).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/"/g,'&quot;');
  const pickJs = (rm,k) => `event.stopPropagation();PBX.pick('${jsq(rm)}','${k||''}')`;
  // summary card (rm='' = sab RMs)
  const statC=(n,l,col,k,cur)=>`<div class="pbx-stat${n?' pbx-clk':''}${cur?' on':''}" style="--c:${col}"${n?` onclick="${pickJs('',k)}" title="Click to see only these"`:''}><div class="n">${nf(n)}</div><div class="l">${l}</div></div>`;
  // table cell
  const numC=(v,rm,k,style,extra)=>`<td class="num${(+v)?' pbx-clk':''}" style="${style||''}"${(+v)?` onclick="${pickJs(rm,k)}" title="Click to see only these"`:''}>${nf(v)}${extra||''}</td>`;
  function pick(rm,k){
    if(!myRm()) $('pbxv-rm').value=rm||'';
    $('pbxv-k').value=k||'';
    renderVerify();
    setTimeout(()=>{ const h=$('pbxv-listh'); if(h) h.scrollIntoView({behavior:'smooth',block:'start'}); },30);
  }
  // list heading: kaunsa filter laga hai + "show all"
  function filtHtml(fr,me){
    const ksel=$('pbxv-k'), k=ksel.value;
    const parts=[];
    if(fr && !me) parts.push(`RM: <b>${esc(fr)}</b>`);
    if(k) parts.push(`<b>${esc(ksel.options[ksel.selectedIndex].text)}</b>`);
    if(!parts.length) return '';
    return ` <span class="pbx-filt">${parts.join(' · ')} <a href="#" style="color:var(--teal)" onclick="event.preventDefault();PBX.pick('','')">✕ show all</a></span>`;
  }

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
      <div id="pbx-br"></div>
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
        else if(lineNum7(a)===SHARED_NUM){ label='📱 MF mobile <small style="color:#64748b;font-weight:500">9204795300</small>'; const d=shPick||canonUser('Megha');
          sel=`<select class="pbx-sel" data-agent="${esc(a)}" onchange="PBX.setAgent(this)" title="If another MF RM logs the call from their own login, that call goes to them">${(users.includes(d)?users:[d,...users]).map(n=>`<option ${n===d?'selected':''}>${esc(n)}</option>`).join('')}</select>`; }
        else {
          const cu=autoUser(a), ln=isLine(a), hint=ln&&lineHint[a]&&lineHint[a].name===cu;
          label = ln ? `Line ${esc(a.split('-')[0])}${lineNo(s.trunk)?` <small style="color:#64748b;font-weight:500">${esc(lineNo(s.trunk))}</small>`:''}` : esc(a);
          sel=`<select class="pbx-sel ${cu?'':'warn'}" data-agent="${esc(a)}" onchange="PBX.setAgent(this)">
             <option value="">${ln?'Client’s RM (auto)':`Keep as “${esc(a)}”`}</option>${users.map(n=>`<option ${n===cu?'selected':''}>${esc(n)}</option>`).join('')}</select>${hint?`<div style="font-size:.7rem;color:#0f7a45;margin-top:2px">✓ suggested from ${nf(lineHint[a].n)} earlier calls (${lineHint[a].pct}% match)</div>`:''}`;
        }
        return `<tr${a==='§SYS'?' class="pbx-sys"':''}><td><b>${label}</b></td><td style="min-width:300px">${sel}</td><td class="num">${nf(s.inc)}</td><td class="num">${nf(s.out)}</td><td class="num" style="color:#0f7a45;font-weight:700">${nf(s.con)}</td><td class="num">${nf(s.miss)}</td><td class="num">${fmtDur(s.talk)}</td></tr>`;
      }).join('')+`</tbody><tfoot><tr><td>TOTAL (RM calls)</td><td></td><td class="num">${nf(T.inc)}</td><td class="num">${nf(T.out)}</td><td class="num">${nf(T.con)}</td><td class="num">${nf(T.miss)}</td><td class="num">${fmtDur(T.talk)}</td></tr>${sysRow?`<tr class="pbx-sys"><td style="font-weight:600;color:#64748b;background:#f8fafc;border-top:1px solid #e2e8f0">🤖 Post-trade auto calls</td><td style="font-weight:500;color:#64748b;background:#f8fafc;border-top:1px solid #e2e8f0"><i>System — not counted</i></td>${['inc','out','con','miss'].map(k=>`<td class="num" style="font-weight:600;color:#64748b;background:#f8fafc;border-top:1px solid #e2e8f0">${nf(sysRow[k])}</td>`).join('')}<td class="num" style="font-weight:600;color:#64748b;background:#f8fafc;border-top:1px solid #e2e8f0">${fmtDur(sysRow.talk)}</td></tr>`:''}</tfoot></table></div>
      <div id="pbx-list"></div>`;
    $('pbx-preview').innerHTML=h;
    paintBr();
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
  let shPick='';     // MF mobile ka RM — khaali = Megha (default)
  const chosen={};   // user ne khud dropdown badla — auto-suggestion use overwrite na kare
  function setAgent(sel){
    const a=sel.getAttribute('data-agent'); if(lineNum7(a)===SHARED_NUM){ shPick=sel.value; return; }   // sirf isi file ke liye; agli baar phir Megha
    rmMap[a]=sel.value; chosen[a]=true;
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
    if(typeof _impSaving!=='undefined' && _impSaving && !(await _impReady('pbxModal'))) return;   // pichhla save khatam hote hi apne-aap chalega
    if(!parsed) return;
    if(!isBr(pvBr)){ toast('Please choose the branch first','error'); const b=$('pbx-br'); if(b) b.scrollIntoView({behavior:'smooth',block:'center'}); return; }
    if(pvBrAuto!==null && pvBr!==pvBrAuto && !confirm(`${pvScan&&pvScan.br!==null?`Code ${BR_CODE[pvBrAuto]} (${BR.names[pvBrAuto]}) was found in this file.`:`These PBX lines / agents were saved under "${BR.names[pvBrAuto]}" earlier.`}\n\nSave this file under "${BR.names[pvBr]}"?`)) return;
    const btn=$('pbxImportGo');
    btn.disabled=true; btn.textContent='⏳ Saving…';
    try{
      await window.waitForFdb(8000);
      if(!window.fdb) throw new Error('Could not connect to the server — please check the internet');
      // RM mapping save (auto-match wale bhi, taaki agli baar same rahe)
      [...new Set(parsed.calls.map(c=>c.agent).filter(Boolean))].forEach(a=>{
        if(lineNum7(a)===SHARED_NUM){ delete rmMap[a]; return; }
        if(chosen[a]){ if(!rmMap[a]) delete rmMap[a]; return; }          // khud chuna ("Client's RM" / "Keep as" = koi mapping nahi)
        if(!rmMap[a]){ const v=autoUser(a); if(v) rmMap[a]=v; else delete rmMap[a]; }
      });
      parsed.calls.forEach(c=>{ if(!c.system && c.agent) BR.ag[c.agent]=pvBr; });   // agli baar branch apne-aap
      saveRmMap();

      const u=cur(), nowIso=new Date().toISOString();
      const entries=parsed.calls.map(c=>({
        id:'pbx_'+c.call_id, call_id:c.call_id,
        date:c.date, time:c.time||'', ts:`${c.date}T${c.time||'00:00:00'}+05:30`,
        dir:c.dir||'', number:c.number||'', mobile:c.mobile||'',
        dur:c.dur||'', dur_sec:c.dur_sec||0, status:c.status||'',
        agent:c.agent||'', by:c.system ? '' : isShared(c) ? (shPick||canonUser('Megha')) : ((c.agent && rmMap[c.agent]) || (isLine(c.agent) ? '' : (c.agent||''))),
        pbx_code:c.pbx_code||'', trunk:c.trunk||'', system:c.system||'', ring_sec:(c.ring_sec==null?null:c.ring_sec),
        match_by:c.match_by||'', client_keys:c.matches.map(m=>m.seg+'|'+m.id),
        clients:c.matches.map(m=>({seg:m.seg,id:m.id,name:m.name})),
        br:pvBr, uploaded_by:u?u.name:'', uploaded_at:nowIso
      }));

      // 25-Dec-2026 SPEED: popup turant band; calls + Last Call Date background me save
      // hote hain (upar ki patti: saving / saved / Try again).
      const latest={}, brName=BR.names[pvBr], months=[...new Set(entries.map(e=>e.date.slice(0,7)))];   // latest: seg|id → date
      // Last Call Date — sirf Connected RM call (post-trade auto call nahi), aur sirf agar naya ho
      entries.forEach(e=>{ if(e.system || !isConS(e.status)) return;
        e.client_keys.forEach(k=>{
          if(k.startsWith('mf|')){ const c=mfById()[k.slice(3)]; if(c && !mfCallOk(c,mfRm(c.rm),e,e.date)) return; }   // doosre RM ki call se MF ki date mat badlo
          if(!latest[k] || e.date>latest[k]) latest[k]=e.date; }); });
      const pend={eq_clients:new Set(), mf_clients:new Set()};   // jo cloud me abhi save nahi hue (Try again ke liye)
      let up=null;
      const job=async()=>{
        // calls aur Last Call Date saath-saath save (Try again par dono dobara — double nahi hota)
        const callsP=upsertArch(KEY, entries, mergeCalls).then(r=>{ up=r; return {ok:true}; }, e=>{ console.log('pbx calls save err',e); return {ok:false, error:e.message||String(e)}; });
        const rs=await Promise.all([callsP].concat([['equity','eq_clients'],['mf','mf_clients']].map(async([seg,key])=>{
          const out=[];
          (DB.get(key)||[]).forEach(c=>{
            const d=latest[seg+'|'+c.id]; if(!d) return;
            if(!c.last_call_date || String(c.last_call_date).slice(0,10)<d){ pend[key].add(c.id); out.push({...c,last_call_date:d}); }
            else if(pend[key].has(c.id)) out.push(c);
          });
          return out.length ? DB.setClientsBulk(key,out) : null;
        })));
        return rs.find(r=>r && r.ok===false) || {ok:true};
      };
      const done=()=>{
        refreshAfterImport(months);
        toast(`✅ ${brName}: PBX calls saved — ${nf(up.added)} new, ${nf(up.updated)} already saved (updated) · Last Call Date updated for ${nf(pend.eq_clients.size)} Equity and ${nf(pend.mf_clients.size)} MF clients`,'success');
        try{ const pg=getCurrentPageId(); if(pg==='eq-clients') renderEqTable(); else if(pg==='mf-clients') renderMfTable(); updateBadges(); }catch(_){}
      };
      if(typeof _impRun==='function'){ closeModal('pbxModal'); _impRun(job, done); }
      else { const r=await job(); if(r.ok===false) throw new Error(r.error); closeModal('pbxModal'); done(); }   // purani app-1 file ke saath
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
      const ks=[k];                                              // MF: usi PAN wale Equity client ki calls bhi
      if(seg==='mf'){ const c=(DB.get('mf_clients')||[]).find(x=>x.id===id); if(c) eqTwins(c).forEach(t=>ks.push('equity|'+t.id)); }
      const mine=all.filter(e=>(e.client_keys||[]).some(x=>ks.includes(x))).sort((a,b)=>String(b.ts).localeCompare(String(a.ts)));
      const more = !allMonths && months.length>3;
      const con=mine.filter(e=>!isSys(e) && isConS(e.status));
      let h=`<div class="form-section">📞 PBX Calls (${mine.length})${mine.length?` <span style="font-weight:600;color:var(--gray);text-transform:none;letter-spacing:0">· ${con.length} connected · talk time ${fmtDur(con.reduce((s,e)=>s+(e.dur_sec||0),0))}${allMonths?'':' · last 3 months'}</span>`:''}</div>`;
      if(!mine.length) h+=`<p style="color:var(--gray);font-size:.82rem">No PBX calls found for this client${allMonths?'':' in the last 3 months'}.</p>`;
      else h+=mine.slice(0,100).map(e=>`<div class="pbx-hist">
          <div class="top">${fmtDate(e.date)} · ${esc((e.time||'').slice(0,5))} — ${e.dir==='Incoming'?'⬇️ Incoming':'⬆️ Outgoing'} · ${esc(agentName(e))}${isSys(e)?'':esc(lineTx(e))}${isSys(e)?' <span class="pbx-tag">auto call after trade</span>':''}</div>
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
    const byKey={}, byMob={}, byCode={}, cov={}, byCall={}, since={}, shared=[], byTail={}, byDay={};
    const push=(map,k,e)=>{ (map[k]=map[k]||[]).push(e); };
    (entries||[]).forEach(e=>{
      if(!e || !e.date || isSms(e)) return;
      const t0=e.time||'';
      if(t0){ const c=cov[e.date]=cov[e.date]||{from:t0,to:t0,calls:0}; if(t0<c.from)c.from=t0; if(t0>c.to)c.to=t0; c.calls++; }
      Object.keys(LATE_LINE).forEach(N=>{ const L=LATE_LINE[N];
        if(e.date>=L.from && (!since[N]||e.date<since[N]) && (lineNum7(e.trunk)===L.num || lineNum7(e.agent)===L.num || lineNum7(e.line)===L.num || String(rmMap[e.agent]||e.agent||'').trim().toUpperCase()===N)) since[N]=e.date; });
      if(isShared(e)) shared.push(e);
      push(byDay,e.date,e);
      if(isSys(e)) return;            // post-trade auto call — RM call nahi, match me mat gino
      (e.client_keys||[]).forEach(k=>push(byKey,k+'|'+e.date,e));
      if(e.mobile) push(byMob,e.mobile+'|'+e.date,e);
      else if(!e.pbx_code){ const t=tailOf(e); if(t) push(byTail,t.slice(-7)+'|'+e.date,e); }   // code ho to code hi pakka hai
      if(e.pbx_code) push(byCode,normCode(e.pbx_code)+'|'+e.date,e);
      if(e.call_id) byCall[String(e.call_id)]=e;
    });
    return {byKey,byMob,byTail,byDay,byCode,cov,byCall,since,shared,entries:(entries||[]).filter(e=>!isSms(e))};
  }
  // Is number ki calls — poora number + adhoora (aakhri ank) wali
  function callsOfMob(idx, m, date){
    return (idx.byMob[m+'|'+date]||[]).concat((idx.byTail[m.slice(-7)+'|'+date]||[]).filter(e=>tailFull(tailOf(e),m)===m));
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
  const lastUp = d => (d||[]).reduce((m,e)=>e && e.uploaded_at && String(e.uploaded_at)>m.at ? {at:String(e.uploaded_at),by:e.uploaded_by||''} : m, {at:'',by:''});
  const sig = d => !d ? '' : d.length+'|'+((d[0]||{}).id||'')+'|'+((d[d.length-1]||{}).id||'')+'|'+lastUp(d).at;
  // 🕒 File last baar kab upload hui (23-Dec-2026, Dilip) — hamesha India time
  function upStr(at, by){
    const d=new Date(at||''); if(!at || isNaN(d)) return '';
    const dt=fmtDate(d.toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})), tm=d.toLocaleTimeString('en-US',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit',hour12:true});
    return `<b>${esc(dt)}, ${esc(tm)}</b>${by?` by <b>${esc(by)}</b>`:''}`;
  }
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
          const sq=archSeq[ck]||0;
          const d=await DB.fetchLogMonth(key,month) || [];
          if((archSeq[ck]||0)!==sq && archMem[ck]){ try{ DB._archCache[ck]={at:Date.now(), data:archMem[ck].data}; }catch(_){} return archMem[ck].data; }   // beech me naya upload save hua — purani copy mat rakho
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
  // Abhi-abhi save kiya mahina seedhe device cache me — dobara download nahi
  const archSeq={};
  function seedArch(key, month, list){
    const ck=key+'|'+month, by={};
    list.forEach(x=>{ if(x&&x.id) by[x.id]=x; });
    const data=Object.values(by).sort((a,b)=>String(b.ts||b.date||'').localeCompare(String(a.ts||a.date||'')));   // DB.fetchLogMonth jaisa hi
    archSeq[ck]=(archSeq[ck]||0)+1;
    archMem[ck]={at:Date.now(), data}; idbSet(ck,{at:Date.now(), data});
    try{ DB._archCache[ck]={at:Date.now(), data}; }catch(_){}
  }
  function dropArch(key){ Object.keys(archMem).forEach(k=>{ if(k.startsWith(key+'|')) delete archMem[k]; }); }
  // naya data aaya — khuli screen chupchap dobara banao
  function onArchUpdate(){
    if(pbxFilterOn('eq')){ try{ renderEqTable(); }catch(_){} }
    if(pbxFilterOn('mf')){ try{ renderMfTable(); }catch(_){} }
    decorateAll();
    if(myRm()) setTimeout(checkShort, 1500);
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

  // MF investor jo Equity client bhi hai (same PAN) — PBX me uski call Client Code
  // ya Equity wale number se aa sakti hai. Minor me guardian ka PAN hota hai = baat usi se hoti hai.
  // PAN na mile to same mobile (table ke E badge jaisa hi)
  let _twAt=0, _tw={}, _twM={};
  function eqTwins(c){
    const p=String((c&&c.pan)||'').trim().toUpperCase(), m=mob10(c&&c.mobile);
    if(Date.now()-_twAt>5000){ _tw={}; _twM={}; (DB.get('eq_clients')||[]).forEach(x=>{ const k=String(x.pan||'').trim().toUpperCase(), q=mob10(x.mobile); if(k) (_tw[k]=_tw[k]||[]).push(x); if(q) (_twM[q]=_twM[q]||[]).push(x); }); _twAt=Date.now(); }
    return (/^[A-Z]{5}\d{4}[A-Z]$/.test(p) && _tw[p]) || (m && _twM[m]) || [];
  }
  // MF record ka RM ("PUJA MADAM" / "PUJA") → CRM user ka naam
  let _allRm=false;      // RM Scorecard: RM ke login me bhi sab RMs ka hisaab Admin jaisa hi
  function mfRm(raw){
    const r=String(raw||'').trim(), R=r.toUpperCase(); if(!R) return '';
    const us=DB.get('users')||[], has=u=>!!u && (u.mf_dealers||[]).some(d=>String(d||'').trim().toUpperCase()===R);
    const u=us.find(x=>String(x.name||'').trim().toUpperCase()===R) || (!_allRm && myRm() && has(cur()) ? cur() : null) || us.find(has);
    return u ? String(u.name).trim() : (typeof normRm==='function' ? normRm(r) : r);
  }
  /* ── ≈ Andaaze wala match (2-Jan-2027, Dilip) ─────────────────────────────
     Number ke sirf aakhri 4-9 ank aaye aur akele number se pakka na ho, to teen
     baatein saath dekho: (1) call usi RM ki line se  (2) us din RM ne us client ko
     CRM me update kiya  (3) update call ke BAAD hua.
       6+ ank → usi din kabhi bhi update · 4-5 ank → call ke 60 min ke andar update.
     Do alag number wale client fit hon → jiska update call ke 10 min me hai aur doosre
     ka 30+ min door, wahi; warna kisi ko nahi. Screen par "≈ last N digits" likha aata hai.
     Jo call kisi client se pakki judi hai use yahan nahi chhoote. */
  let _dyAt=0, _dyL={}, _dyC={};
  function dayIdx(){
    if(Date.now()-_dyAt<8000) return; _dyAt=Date.now(); _dyL={}; _dyC={};
    const seen={}, add=l=>{ if(!l||!l.client_id||!l.date||l.seg==='lead'||seen[l.id]) return; seen[l.id]=1; (_dyL[l.date]=_dyL[l.date]||[]).push(l); };
    (DB.get('call_logs')||[]).forEach(add);
    Object.keys(archMem).forEach(k=>{ if(k.startsWith('call_logs|')) (archMem[k].data||[]).forEach(add); });
    [['equity','eq_clients'],['mf','mf_clients']].forEach(([seg,key])=>(DB.get(key)||[]).forEach(c=>{ const d=String(c.last_call_date||'').slice(0,10); if(d) (_dyC[d]=_dyC[d]||[]).push([seg,c]); }));
  }
  const _fz={};
  function fuzzyFor(idx, date){
    const h=_fz[date]; if(h && h.idx===idx && Date.now()-h.at<8000) return h.m;
    const m={}; _fz[date]={idx, at:Date.now(), m};
    const calls=(idx.byDay[date]||[]).filter(e=>{
      if(e.mobile || isSys(e) || !isConS(e.status)) return false;
      const d=String(e.number||'').replace(/\D/g,''); if(d.length<4 || d.length>9) return false;
      if(Object.keys(DEFAULT_LINES).concat(SHARED_NUM).some(n=>n.endsWith(d.slice(-7)))) return false;      // office ka apna number
      if(e.pbx_code && eqCode()[normCode(e.pbx_code)]) return false;                                        // code se pakka
      return !(d.length>=7 && tailFull(d));                                                                 // number se pakka
    });
    if(!calls.length) return m;
    dayIdx();
    const P={}, get=(seg,c)=>P[seg+'|'+c.id]=P[seg+'|'+c.id]||{key:seg+'|'+c.id, seg, c, logs:[]};
    (_dyL[date]||[]).forEach(l=>{ const seg=l.seg==='mf'?'mf':'equity', c=(seg==='mf'?mfById():eqById())[l.client_id]; if(c) get(seg,c).logs.push(l); });
    (_dyC[date]||[]).forEach(([seg,c])=>get(seg,c));
    const items=[];
    Object.values(P).forEach(p=>{
      const rm=p.seg==='mf'?mfRm(p.c.rm):p.c.rm, who=[rm].concat(p.logs.map(l=>l.by)).filter(Boolean), ts=p.logs.map(l=>l.ts).filter(t=>t && istDate(t)===date).map(t=>toSec(istTime(t)));
      const nums=[p.c.mobile,p.c.alt_mobile].map(mob10).filter(Boolean);
      if(nums.length && !lookupDirect(idx,p.seg,p.c,date).some(e=>isConS(e.status))) nums.forEach(n=>items.push({key:p.key,n,who,ts}));   // jiski call mil chuki, use chhodo
      famFromLogs(p.logs).forEach(f=>{ const fc=f.id&&eqById()[f.id]; [f.mobile, fc&&fc.mobile, fc&&fc.alt_mobile].map(mob10).filter(Boolean).forEach(n=>items.push({key:'fm|'+n,n,who,ts})); });
    });
    calls.forEach(e=>{
      const d=String(e.number).replace(/\D/g,''), a=knownAgent(e), t0=toSec(e.time), sh=isShared(e) && e.date>=TEAM_FROM;
      const fit=items.filter(x=>x.n.endsWith(d)).map(x=>{
        if(a ? !x.who.some(w=>sameRm(w,a)||(sh&&isTeam(w))) : d.length<6) return null;
        const g=x.ts.map(t=>t-t0).filter(z=>z>=-120);
        const gap=g.length?Math.max(0,Math.min(...g)):null;
        if(d.length>=6 ? (x.ts.length && gap==null) : (gap==null || gap>3600)) return null;
        return {...x,gap:gap==null?1e9:gap};
      }).filter(Boolean).sort((p,q)=>p.gap-q.gap);
      if(!fit.length) return;
      const n=fit[0].n, oth=fit.find(x=>x.n!==n);
      if(oth && !(fit[0].gap<=600 && oth.gap>=1800)) return;
      const c={...e,_fz:d.length}; fit.filter(x=>x.n===n).forEach(x=>{ const L=m[x.key]=m[x.key]||[]; if(!L.some(y=>y.id===c.id)) L.push(c); });
    });
    return m;
  }
  let _ecAt=0,_ec={};
  const eqCode = () => { if(Date.now()-_ecAt>8000){ _ecAt=Date.now(); _ec={}; (DB.get('eq_clients')||[]).forEach(c=>{ if(c.code) _ec[normCode(c.code)]=1; }); } return _ec; };
  const fzTx = e => e._fz ? ` ≈ last ${e._fz} digits` : '';
  function lookupCalls(idx, seg, c, date){
    const out={}; lookupDirect(idx,seg,c,date).forEach(e=>{ out[e.id]=e; });
    const F=fuzzyFor(idx,date), ks=[seg+'|'+c.id]; if(seg==='mf') eqTwins(c).forEach(t=>ks.push('equity|'+t.id));
    ks.forEach(k=>(F[k]||[]).forEach(e=>{ if(!out[e.id]) out[e.id]=e; }));
    return Object.values(out).sort((a,b)=>String(a.time).localeCompare(String(b.time)));
  }
  function lookupDirect(idx, seg, c, date){
    const out={}; const add=a=>(a||[]).forEach(e=>{ out[e.id]=e; });
    add(idx.byKey[seg+'|'+c.id+'|'+date]);
    [c.mobile,c.alt_mobile].forEach(m=>{ const k=mob10(m); if(k) add(callsOfMob(idx,k,date)); });
    if(seg==='equity' && c.code) add(idx.byCode[normCode(c.code)+'|'+date]);
    if(seg==='mf') eqTwins(c).forEach(t=>add(lookupDirect(idx,'equity',t,date)));
    return Object.values(out).sort((a,b)=>String(a.time).localeCompare(String(b.time)));
  }
  // PBX call kis RM ki — abhi ki mapping se (purani upload me 'by' agent naam hi ho sakta hai)
  // PBX naam → CRM user (POOJA → Puja), 30 sec cache
  const _uf={}; let _ufAt=0;
  const userFor = a => { if(Date.now()-_ufAt>30000){ Object.keys(_uf).forEach(k=>delete _uf[k]); _ufAt=Date.now(); } if(!(a in _uf)) _uf[a]=autoUser(a)||''; return _uf[a]; };
  let _eqAt=0, _eqById={};
  const eqById = () => { if(Date.now()-_eqAt>5000){ _eqById={}; (DB.get('eq_clients')||[]).forEach(c=>_eqById[c.id]=c); _eqAt=Date.now(); } return _eqById; };
  let _mfAt=0, _mfById={};
  const mfById = () => { if(Date.now()-_mfAt>5000){ _mfById={}; (DB.get('mf_clients')||[]).forEach(c=>_mfById[c.id]=c); _mfAt=Date.now(); } return _mfById; };
  const canonUser = n => { const u=(DB.get('users')||[]).find(x=>String(x.name||'').trim().toUpperCase()===String(n).toUpperCase()); return u ? u.name : (userFor(String(n).toUpperCase()) || n); };
  // Pakka pata RM (naam / mapping se) — '' = line kis RM ki hai pata nahi
  const knownAgent = e => {
    if(isShared(e)) return sharedAgent(e);
    const a=String(e.agent||'').toUpperCase().trim();
    if(a && !isLine(a)){
      if(rmMap[a]||DEFAULT_ALIAS[a]) return rmMap[a]||DEFAULT_ALIAS[a];
      return userFor(a) || e.by || e.agent;                        // POOJA → Puja (CRM ka naam)
    }
    // line: (1) is number wali line ki chuni hui mapping  (2) fixed number list
    //       (3) purani "TRUNK1" (bina number) mapping  (4) client ka RM
    const key = e.trunk ? lineLabel(e.trunk) : a;
    if(key && rmMap[key]) return rmMap[key];
    const n = lineNum7(e.trunk) || lineNum7(a);
    if(n && DEFAULT_LINES[n]) return canonUser(DEFAULT_LINES[n]);
    if(a && (rmMap[a]||DEFAULT_ALIAS[a])) return rmMap[a]||DEFAULT_ALIAS[a];
    if(e.by && !isLine(e.by)) return e.by;
    return '';
  };
  const agentName = e => {
    if(isSys(e)) return '🤖 Post-trade';
    if(e._ag) return e._ag;
    const kn=knownAgent(e); if(kn) return kn;
    // line (TRUNK4) bina mapping / agent hi nahi → client ka apna RM
    const k=(e.client_keys||[]).find(x=>String(x).startsWith('equity|')); const c=k && eqById()[k.slice(7)];
    if(c && c.rm) return c.rm;
    const mk=(e.client_keys||[]).find(x=>String(x).startsWith('mf|')), mc=mk && mfById()[mk.slice(3)];   // sirf MF investor hai
    return (mc && mfRm(mc.rm)) || '—';
  };
  const istTime = ts => { try{ const d=new Date(ts); if(isNaN(d)) return ''; return pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds()); }catch(e){ return ''; } };
  const istDate = ts => { try{ const d=new Date(ts); if(isNaN(d)) return ''; return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); }catch(e){ return ''; } };

  /* ── 👪 Family (sirf call log se) ───────────────────────────────────────
     RM ne call log me bataya ki baat family member se hui (fam_id = Equity
     client, ya fam_mobile = number). Us din us member / number ki connected
     PBX call mili to "👪 via family". */
  function famFromLogs(logs){
    const out={};
    (logs||[]).forEach(l=>{ if(!l) return;
      if(l.fam_id) out['i'+l.fam_id]={id:l.fam_id, name:l.fam_name||'', mobile:mob10(l.fam_mobile)};
      else if(mob10(l.fam_mobile)) out['m'+mob10(l.fam_mobile)]={id:'', name:l.fam_name||'', mobile:mob10(l.fam_mobile)};
    });
    return Object.values(out);
  }
  function famCheck(idx, date, fams){
    if(!idx || !fams || !fams.length) return [];
    const eq={}; (DB.get('eq_clients')||[]).forEach(c=>eq[c.id]=c);
    const out={};
    fams.forEach(f=>{
      const m=f.id && eq[f.id];
      const via=(m && (m.name||m.code)) || f.name || f.mobile;
      const add=e=>{ if(isSys(e) || !isConS(e.status)) return; if(!out[e.id]) out[e.id]={...e, _via:via}; };
      if(m) lookupCalls(idx,'equity',m,date).forEach(add);
      if(f.mobile) callsOfMob(idx,f.mobile,date).forEach(add);
      const F=fuzzyFor(idx,date); [f.mobile, m&&m.mobile, m&&m.alt_mobile].map(mob10).filter(Boolean).forEach(n=>(F['fm|'+n]||[]).forEach(add));
    });
    return Object.values(out).sort((a,b)=>String(a.time).localeCompare(String(b.time)));
  }
  // verify() ke baad: direct call nahi mili par family member se mili
  function withFamily(v, idx, date, fams){
    if(!fams || !fams.length || v.k==='ok' || v.k==='none') return v;
    const fc=famCheck(idx, date, fams);
    if(fc.length) return {...v, k:'fam', calls:fc.concat(v.calls||[]), fams};
    return {...v, fams};
  }

  // → {k:'ok'|'try'|'bad'|'late'|'none', calls:[], cov, logT}
  function verify(seg, c, date, logTs){
    date=String(date||'').slice(0,10);
    if(!date) return {k:'none',calls:[]};
    const idx=idxFor(date); if(!idx) return {k:'none',calls:[]};
    const cov=idx.cov[date]; if(!cov) return {k:'none',calls:[]};
    const calls=lookupCalls(idx,seg,c,date);
    if(calls.some(e=>/connected/i.test(e.status)&&!/not connected/i.test(e.status))) return {k:'ok',calls,cov};
    if(calls.length) return {k:'try',calls,cov};
    const logT = (logTs && istDate(logTs)===date) ? istTime(logTs) : '';
    if(logT){ if(logT>cov.to && cov.to<FULL_DAY_AFTER) return {k:'late',calls,cov,logT}; return {k:'bad',calls,cov,logT}; }
    if(cov.to<FULL_DAY_AFTER) return {k:'late',calls,cov};
    return {k:'bad',calls,cov};
  }
  // Kya ye call is MF investor ki maani jaye?
  const sameEqRm = (c,rm) => !!rm && eqTwins(c).some(x=>sameRm(x.rm,rm));
  function mfCallOk(c, rm, e, date, loggers){
    if(!rm || sameEqRm(c,rm)) return true;
    const a=knownAgent(e);
    if(isShared(e) || a && (sameRm(a,rm) || sameRm(a,'Megha') || (loggers||[]).some(p=>sameRm(p,a)))) return true;
    if(eqTwins(c).length) return false;                       // Equity RM alag — call usi ki hogi
    return a ? !(DB.get('users')||[]).some(u=>sameRm(u.name,rm)) : !isExcl(rm,date);     // sirf MF client: RM "Office" / line pata nahi = maan lo
  }
  let _efAt=0, _ef={};
  function eqFams(c, date){
    if(Date.now()-_efAt>5000){ _ef={}; (DB.get('call_logs')||[]).forEach(l=>{ if(l && l.seg!=='mf' && l.seg!=='lead' && (l.fam_id||l.fam_mobile)) (_ef[l.client_id+'|'+l.date]=_ef[l.client_id+'|'+l.date]||[]).push(l); }); _efAt=Date.now(); }
    return [].concat(...eqTwins(c).map(t=>famFromLogs(_ef[t.id+'|'+date])));
  }
  /* MF ka natija: call KISNE ki, ye bhi dekho. people = MF RM + us din jisne MF me call log ki */
  function mfVerdict(c, date, logs){
    logs=(logs||[]).slice().sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
    const idx=idxFor(date), rm=mfRm(c.rm), last=logs[logs.length-1]||{}, fams=famFromLogs(logs);
    const tag=v=>({...v, who:rm, calls:(v.calls||[]).map(e=>({...e, _ag:knownAgent(e)||'RM not known'}))});
    const base=verify('mf',c,date,last.ts), con=(base.calls||[]).some(e=>isConS(e.status));
    const same=sameEqRm(c,rm), ok=e=>mfCallOk(c,rm,e,date,logs.map(l=>l.by));
    if((base.calls||[]).some(e=>isConS(e.status)&&ok(e))) return tag(base);          // sahi RM ki call mil gayi → ✅
    const exL=logs.filter(l=>isExcl(l.by,date)).pop();
    if(exL) return tag({...base, k:'mob', by:exL.by, mobT:istTime(exL.ts), note:exL.note||''});   // khud log ki (mobile se)
    if(isExcl(rm,date) && !logs.length) return con ? tag({...base,k:'oth'}) : {k:'none',calls:[]};
    let v = base.k==='ok' ? {...base,k:'oth'} : base;
    const f=withFamily(v, idx, date, same ? fams.concat(eqFams(c,date)) : fams);      // same RM: Equity log ka family member bhi
    v = f.k==='fam' && !f.calls.some(e=>e._via&&ok(e)) ? {...f,k:'oth'} : f;
    if(isExcl(rm,date) && v.k!=='oth' && v.k!=='fam') return {k:'none',calls:[]};
    return tag({...v, nl:logs.some(l=>sameRm(l.by,rm))});
  }
  /* MF mobile wale (Megha / Rajni) ka apna log: call MF mobile se ho aur usi ki ho → ✅ ; doosre ki call mili → 🔁 */
  function teamVerdict(seg, c, date, logs, who){
    logs=(logs||[]).slice().sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
    const idx=idxFor(date), last=logs[logs.length-1]||{}, base=verify(seg,c,date,last.ts);
    const ok=e=>{ if(!isConS(e.status)) return false; if(!isShared(e)) return sameRm(knownAgent(e),who); sharedIdx(); const b=sharedLogger(e); return !b || sameRm(b,who); };
    const tag=v=>({...v, who, nl:true, calls:(v.calls||[]).map(e=>({...e, _ag:ok(e)?who:(knownAgent(e)||'RM not known')}))});
    if((base.calls||[]).some(ok)) return tag(base);
    const f=withFamily(base.k==='ok'?{...base,k:'oth'}:base, idx, date, famFromLogs(logs));
    return tag(f.k==='fam' && !f.calls.some(e=>e._via&&ok(e)) ? {...f,k:'oth'} : f);
  }
  const VI = {
    oth: {ic:'🔁', col:'#1d4ed8', bg:'#eff6ff', chip:'#dbeafe', lbl:'Another RM spoke, not the MF RM', xl:{bg:'FFDDEBF7',font:'FF1F4E78'}},
    mob: {ic:'📱', col:'#0e7490', bg:'#ecfeff', chip:'#cffafe', lbl:'Logged by back office (mobile call)', xl:null},
    ok:  {ic:'✅', col:'#0f7a45', bg:'#ecfdf5', chip:'#d1fae5', lbl:'Verified — call found',  xl:{bg:'FFC6EFCE',font:'FF006100'}},
    try: {ic:'🟠', col:'#b45309', bg:'#fffbeb', chip:'#fef3c7', lbl:'Only a missed / failed attempt', xl:{bg:'FFFFEB9C',font:'FF9C6500'}},
    fam: {ic:'👪', col:'#6d28d9', bg:'#f5f3ff', chip:'#ede9fe', lbl:'Verified via family member', xl:{bg:'FFE4DFEC',font:'FF5B21B6'}},
    bad: {ic:'❌', col:'#b91c1c', bg:'#fef2f2', chip:'#fee2e2', lbl:'No call in PBX',          xl:{bg:'FFFFC7CE',font:'FF9C0006'}},
    late:{ic:'❔', col:'#64748b', bg:'#f8fafc', chip:'#f1f5f9', lbl:'Cannot verify yet',       xl:null},
    none:{ic:'',   col:'#94a3b8', bg:'#ffffff', lbl:'No PBX file for this day', xl:null}
  };
  function verTip(v){
    const cv=v.cov?` (PBX file covers ${v.cov.from.slice(0,5)}–${v.cov.to.slice(0,5)})`:'';
    if(v.k==='oth'||v.k==='mob'){
      const lines=(v.calls||[]).map(e=>`${(e.time||'').slice(0,5)} ${e.dir==='Incoming'?'In':'Out'} · ${agentName(e)}${lineTx(e)} · ${e.dur||'—'} · ${e.status}${e._via?' · with '+e._via:''}`).join('\n');
      if(v.k==='mob') return `${v.by} logged this call in the CRM${v.mobT?' at '+v.mobT.slice(0,5):''}${v.note?`\nNote: ${v.note}`:''}\nCalled from mobile — the PBX cannot confirm it.${lines?`\n\nOffice PBX calls that day:\n${lines}`:''}`;
      return `Another RM spoke to this client — not ${v.who}${cv}\n${lines}\n\n${v.nl?`${v.who} logged a call, but no PBX call by ${v.who} was found.`:`${v.who} has not logged any call for this day.`}`;
    }
    if(v.k==='fam') return `RM logged that they spoke to a family member${cv}\n`+v.calls.filter(e=>e._via).map(e=>`${(e.time||'').slice(0,5)} · ${agentName(e)}${lineTx(e)} · with ${e._via} · ${e.dur||'—'}`).join('\n');
    if(v.k==='ok'||v.k==='try') return `${VI[v.k].lbl}${cv}\n`+v.calls.map(e=>`${(e.time||'').slice(0,5)} ${e.dir==='Incoming'?'In':'Out'} · ${agentName(e)}${lineTx(e)} · ${e.dur||'—'} · ${e.status}${(!isConS(e.status)&&e.ring_sec!=null)?` · attempt lasted ${e.ring_sec}s (start to end)`:''}`).join('\n');
    if(v.k==='bad') return `No PBX call with this client on this day${cv}${v.logT?`\nRM logged the call at ${v.logT.slice(0,5)}`:''}\nThe RM may have updated it by mistake (or called from a personal mobile).`;
    if(v.k==='late') return `Cannot verify yet${cv}${v.logT?`\nRM logged at ${v.logT.slice(0,5)} — the PBX file does not cover that time.`:'\nThe PBX file does not cover the full day.'}\nUpload the full-day file to check.`;
    return 'No PBX file uploaded for this day';
  }

  /* ── ⚡ Short attempts (ring < 15 sec, dobara try nahi) ─────────────────── */
  // 17-Dec-2026 (Dilip): desk phone (TRUNK) = 20 sec, click-to-call (1600_S2KID) = 60 sec
  // — click-to-call me system pehle RM ka phone milata hai, isliye uska samay zyada
  const SHORT_SEC = 20, SHORT_SEC_C2C = 60;
  const isC2C = e => /s2kid/i.test(e.trunk||'') || /s2kid/i.test(e.agent||'') || /s2kid/i.test(e.line||'');
  const shortLim = e => isC2C(e) ? SHORT_SEC_C2C : SHORT_SEC;
  function shortInfo(v){
    if(!v || v.k!=='try') return null;
    const out=(v.calls||[]).filter(e=>!isSys(e) && e.dir!=='Incoming' && !isConS(e.status));
    if(!out.length || out.some(e=>e.ring_sec==null)) return null;      // samay pata nahi (purana upload) — kuch mat bolo
    if(out.some(e=>(+e.ring_sec||0)>=shortLim(e))) return null;        // koi ek bhi koshish limit tak chali = theek
    return {n:out.length, max:Math.max(...out.map(e=>+e.ring_sec||0)), calls:out, c2c:out.every(isC2C), mixed:!out.every(isC2C)&&out.some(isC2C)};
  }
  const limTxt = sh => sh.c2c ? `${SHORT_SEC_C2C}s, click-to-call` : sh.mixed ? `${SHORT_SEC}s desk / ${SHORT_SEC_C2C}s click-to-call` : `${SHORT_SEC}s, desk phone`;
  const shortTxt = sh => `⚡ Attempt lasted only ${sh.max}s (limit ${limTxt(sh)})${sh.n>1?` · ${sh.n} tries`:' — not tried again'}`;

  // RM ke apne clients: us din call log hai par PBX me sirf chhoti ring
  function shortRowsFor(me, date){
    const idx=idxFor(date); if(!idx || !idx.cov[date]) return [];
    const eq=eqById(), mf=mfById(), per={};
    (DB.get('call_logs')||[]).forEach(l=>{
      if(!l || l.date!==date || l.seg==='lead' || isExcl(l.by,date)) return;
      (per[l.client_id]=per[l.client_id]||[]).push(l);
    });
    const out=[], told={};
    Object.entries(per).sort((a,b)=>(a[1][0].seg==='mf')-(b[1][0].seg==='mf')).forEach(([id,logs])=>{
      const seg=logs[0].seg==='mf'?'mf':'equity', c=(seg==='mf'?mf:eq)[id];
      if(!c || !sameRm(seg==='mf'?mfRm(c.rm):c.rm, me)) return;
      logs.sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
      const v=seg==='mf' ? mfVerdict(c,date,logs) : withFamily(verify(seg,c,date,logs[logs.length-1].ts), idx, date, famFromLogs(logs));
      if(seg==='mf' && !(v.calls||[]).some(e=>{ const a=knownAgent(e); return !a || sameRm(a,me); })) return;   // koshish doosre RM ki thi
      const sh=shortInfo(v), same=sh && sh.calls.map(e=>e.id).join();   // Equity + MF dono me ho to ek hi baar batao
      if(sh && !told[same] && (told[same]=1)) out.push({key:date+'|'+id, date, c, sh, logT:istTime(logs[logs.length-1].ts)});
    });
    return out;
  }
  const seenKey = () => 'pbx_short_seen_'+String((cur()||{}).name||'').toLowerCase();
  const getSeen = () => { try{ return JSON.parse(localStorage.getItem(seenKey())||'{}'); }catch(e){ return {}; } };
  let shortBusy=false;
  async function checkShort(){
    const me=myRm();
    if(!me || !canSee() || shortBusy) return;
    if($('pbxShortModal') && $('pbxShortModal').classList.contains('open')) return;
    shortBusy=true;
    try{
      const t=today(), y=(()=>{ const d=new Date(t+'T00:00:00'); d.setDate(d.getDate()-1); return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); })();
      await Promise.all([...new Set([t.slice(0,7), y.slice(0,7)])].map(m=>getMonth(m)));
      const seen=getSeen();
      const rows=[...shortRowsFor(me,y), ...shortRowsFor(me,t)].filter(r=>!seen[r.key]);
      if(rows.length) showShort(me, rows);
    }catch(e){ console.log('pbx short check err',e); }
    finally{ shortBusy=false; }
  }
  function showShort(me, rows){
    ensureStyle();
    let d=$('pbxShortModal');
    if(!d){ d=document.createElement('div'); d.className='modal-overlay'; d.id='pbxShortModal'; d.style.zIndex='100000'; document.body.appendChild(d); }
    const first=String(me).split(' ')[0];
    d.innerHTML=`
    <div class="modal" style="width:min(640px,94vw);max-width:94vw">
      <div class="modal-hdr" style="background:linear-gradient(135deg,#b45309,#c2410c)"><h3>📵 Very short call attempts</h3></div>
      <div class="modal-body">
        <p style="font-size:.9rem;line-height:1.55;color:#334155;margin:0 0 12px">Hi ${esc(first)} 👋 These call attempts were <b>too short</b> — under <b>${SHORT_SEC} seconds</b> from the desk phone, or under <b>${SHORT_SEC_C2C} seconds</b> with click-to-call — and were <b>not tried again</b>. That looks like a quick missed call. Please call these clients again properly. 🙏</p>
        <div class="pbx-box scroll" style="max-height:46vh"><table class="pbx-tbl"><thead><tr><th>Client</th><th>Day</th><th>PBX attempt</th></tr></thead><tbody>${
          rows.map(r=>`<tr><td><b>${esc(r.c.name||r.c.code)}</b><br><small style="color:#64748b">${esc(r.c.code||'')}${r.c.mobile?' · '+esc(r.c.mobile):''}</small></td>
            <td style="white-space:nowrap">${r.date===today()?'Today':fmtDate(r.date)}${r.logT?`<br><small style="color:#64748b">logged ${esc(r.logT.slice(0,5))}</small>`:''}</td>
            <td>${r.sh.calls.map(e=>`${esc((e.time||'').slice(0,5))} · attempt <b style="color:#b91c1c">${e.ring_sec}s</b> <small style="color:#64748b">(${isC2C(e)?'click-to-call':'desk phone'})</small> · ${esc(e.status)}`).join('<br>')}</td></tr>`).join('')
        }</tbody></table></div>
      </div>
      <div class="modal-footer"><button class="btn btn-teal" id="pbxShortOk">👍 OK, I’ll call them again</button></div>
    </div>`;
    $('pbxShortOk').onclick=()=>{
      const seen=getSeen(); rows.forEach(r=>{ seen[r.key]=1; });
      // 3 din se purane keys hatao
      const lim=(()=>{ const x=new Date(today()+'T00:00:00'); x.setDate(x.getDate()-3); return x.getFullYear()+'-'+pad(x.getMonth()+1)+'-'+pad(x.getDate()); })();
      Object.keys(seen).forEach(k=>{ if(k.slice(0,10)<lim) delete seen[k]; });
      try{ localStorage.setItem(seenKey(), JSON.stringify(seen)); }catch(e){}
      d.classList.remove('open');
    };
    d.classList.add('open');
  }
  setInterval(()=>{ if(myRm() && canSee()) checkShort(); }, 10*60*1000);

  // ── 1) Table icons ──────────────────────────────────────────────────────
  function latestLogTs(){
    const m={}, fam={}, all={}, seen={};
    const addMf=l=>{ if(!l || l.seg!=='mf' || !l.client_id || seen[l.id]) return; seen[l.id]=1; const k=l.client_id+'|'+l.date; (all[k]=all[k]||[]).push(l); if(!m.__min || String(l.date)<m.__min) m.__min=String(l.date); };
    (DB.get('call_logs')||[]).forEach(addMf);
    const min=m.__min||'9999'; Object.keys(archMem).forEach(k=>{ if(k.startsWith('call_logs|')) (archMem[k].data||[]).forEach(addMf); });
    (DB.get('call_logs')||[]).forEach(l=>{ if(!l||!l.client_id) return; const k=l.client_id+'|'+l.date; if(!m[k] || String(l.ts)>String(m[k]))m[k]=l.ts; if(l.fam_id||l.fam_mobile) (fam[k]=fam[k]||[]).push(l); });
    m.__fam=fam; m.__all=all; m.__min=min;
    return m;
  }
  // Table icon + filter dono yahi natija dikhate hain
  function rowVerdict(seg, c, d, logs){
    const k=c.id+'|'+d;
    if(seg==='mf') return mfVerdict(c,d,logs.__all[k]);
    return withFamily(verify(seg,c,d,logs[k]), idxFor(d), d, famFromLogs(logs.__fam[k]));
  }
  // Live call_logs me sirf haal ke log hote hain — usse purani tareekh ke liye us mahine ka log archive
  // ek baar le aao, warna "log nahi kiya" galat dikhega. → true = abhi aana baaki hai
  const mfLogTried={};
  function needMfLogs(d, logs, need){
    const mo=String(d).slice(0,7);
    if(d>logs.__min || archMem['call_logs|'+mo] || mfLogTried[mo]==='done') return false;
    need.add(mo); return true;
  }
  const getMfLogs = mo => mfLogTried[mo] && mfLogTried[mo]!=='done' ? mfLogTried[mo]
    : (mfLogTried[mo]=loadArch('call_logs',mo).catch(()=>{}).then(()=>{ mfLogTried[mo]='done'; }));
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
    let logs=null; const need=new Set(), needL=new Set();
    trs.forEach(tr=>{
      const b=tr.querySelector('[onclick*="viewClient"]'); if(!b) return;
      const m=(b.getAttribute('onclick')||'').match(/viewClient\('([^']+)'/); if(!m) return;
      const c=clients[m[1]]; if(!c || !c.last_call_date) return;
      const d=String(c.last_call_date).slice(0,10);
      if(!idxFor(d)){ need.add(d.slice(0,7)); return; }
      const cell=tr.children[lc]; if(!cell) return;
      const old=cell.querySelector('.pbxv'); if(old){ old.remove(); cell.style.background=cell.style.color=cell.style.fontWeight=''; }   // naya data aaya to purana laal rang hatao
      if(!logs) logs=latestLogTs();
      if(seg==='mf' && needMfLogs(d,logs,needL)) return;
      const v=rowVerdict(seg,c,d,logs);
      if(v.k==='none') return;
      const sp=document.createElement('span');
      sp.className='pbxv'; sp.textContent=VI[v.k].ic; sp.title=verTip(v);
      sp.style.cssText='margin-left:4px;cursor:help;font-size:.8em';
      cell.appendChild(sp);
      if(v.k==='bad'){ cell.style.background='#fee2e2'; cell.style.color='#b91c1c'; cell.style.fontWeight='700'; }
    });
    need.forEach(mo=>getMonth(mo).then(()=>decorateSoon(containerId,seg)));
    needL.forEach(mo=>getMfLogs(mo).then(()=>decorateSoon(containerId,seg)));
  }
  const TABLES=[['eq-table','equity'],['mf-table','mf']];
  const decorateAll=()=>TABLES.forEach(([id,seg])=>decorateSoon(id,seg));
  function startObservers(){
    if(obsStarted) return; obsStarted=true;
    TABLES.forEach(([id,seg])=>{
      const el=$(id); if(!el) return;
      new MutationObserver(()=>decorateSoon(id,seg)).observe(el,{childList:true});
      decorateSoon(id,seg);
    });
    const t=today(); const prev=(()=>{ const d=new Date(t+'T00:00:00'); d.setDate(0); return d.getFullYear()+'-'+pad(d.getMonth()+1); })();
    Promise.all([getMonth(t.slice(0,7)),getMonth(prev)]).then(()=>{ decorateAll(); setTimeout(checkShort, 4000); });
  }
  function refreshAfterImport(months){
    Object.keys(monthCache).forEach(k=>delete monthCache[k]);
    const ms=[...new Set([today().slice(0,7)].concat(months||[]))];
    Promise.all(ms.map(m=>getMonth(m,true))).then(decorateAll);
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
          <select id="pbxv-seg" onchange="PBX.setSeg(this.value)" title="Which clients to check"><option value="equity">📈 Equity clients</option><option value="mf">🏦 MF investors</option><option value="all">📈 + 🏦 Equity and MF</option></select>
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
  let vTab='logs', vSeg='equity';               // vSeg: 'equity' | 'mf' | 'all'
  const segTxt = () => vSeg==='mf'?'MF investors':vSeg==='all'?'Equity clients and MF investors':'Equity clients';
  const logInfo = () => `All <b>${segTxt()}</b> called on this day (call log, or Last Call Date changed in the form) are checked against the PBX — by ${vSeg==='mf'?'mobile number, or the same person’s Equity account. If the Equity and MF RM are the same, the Equity call counts; if different, only a call by the MF RM or from the MF mobile (9204795300) counts':'Client Code or mobile number'}. Each client is counted under <b>their own ${vSeg==='mf'?'MF RM':'RM'}</b>. Calls logged by Megha or Rajni (MF mobile) are counted under <b>the person who logged them</b>.`;
  function setSeg(s){ vSeg=s; applyTab(); runVerify(); }
  const ORD_INFO = 'Every order in the broker’s order-call file is checked against the PBX: was there a call with the client <b>before the order was placed</b>? Matched by Client Code, mobile number, and the call IDs the broker gives. Each order is counted under the <b>client’s own RM</b>.';
  const legendHtml = (map,keys) => keys.map(k=>`<span style="background:${map[k].chip||map[k].bg};color:${map[k].col}">${map[k].ic} ${map[k].lbl}</span>`).join('');
  function applyTab(){
    const o = vTab==='orders';
    $('pbxv-t-logs').classList.toggle('on',!o); $('pbxv-t-orders').classList.toggle('on',o);
    const k=$('pbxv-k');
    k.innerHTML = o
      ? '<option value="">All results</option><option value="bad">❌ No call with client</option><option value="after">⏱️ Call only after order</option><option value="try">🟠 Only missed call before order</option><option value="ok">✅ Call before order</option><option value="late">❔ Cannot verify yet</option><option value="nonreco">⚠️ Broker: Non Reconciled</option><option value="nrpend">⏳ Non Reconciled — Call ID / Remark pending</option>'
      : '<option value="">All results</option><option value="bad">❌ No call in PBX</option><option value="try">🟠 Only an attempt</option><option value="short">⚡ Short attempt (20s desk / 60s click-to-call)</option><option value="fam">👪 Verified via family</option><option value="ok">✅ Verified</option>'+(vSeg==='equity'?'':'<option value="oth">🔁 Another RM spoke</option>')+'<option value="late">❔ Cannot verify yet</option>';
    $('pbxv-seg').style.display = o ? 'none' : ''; $('pbxv-seg').value = vSeg;
    $('pbxv-exec-w').style.display = o ? '' : 'none';
    $('pbxv-up').style.display = (o && canUse()) ? '' : 'none';
    $('pbxv-info').innerHTML = o ? ORD_INFO : logInfo();
    $('pbxv-legend').innerHTML = o ? legendHtml(OI,['ok','try','after','bad','late']) : legendHtml(VI,vSeg==='equity'?['ok','fam','try','bad','late']:['ok','fam','oth','try','bad','late']);
  }
  function setTab(t){ vTab=t; applyTab(); runVerify(); }
  async function openVerify(date, seg){          // seg='mf' → MF Investors page ka button
    if(!canSee()){ toast('This report is not available for your login','error'); return; }
    ensureVerifyModal();
    vSeg = seg==='mf' ? 'mf' : 'equity'; if(seg==='mf') vTab='logs';
    applyTab();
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
      const idx=await getMonth(m,true);
      // RM ke call logs: live + archive (dedupe by id)
      const byId={};
      // chune hue segment ke logs; Megha / Anjali (back office) ke logs bahar
      const exMf={};
      const want = l => {
        if(!l || l.date!==date || l.seg==='lead' || (l.seg==='mf' ? vSeg==='equity' : vSeg==='mf')) return false;
        if(!isExcl(l.by,date)) return true;
        if(l.seg==='mf') exMf[l.client_id]=1;                    // back office ne log kiya — "form edit" me bhi mat gino
        return false;
      };
      (DB.get('call_logs')||[]).forEach(l=>{ if(want(l)) byId[l.id]=l; });
      try{ (await clP).forEach(l=>{ if(want(l)&&!byId[l.id]) byId[l.id]=l; }); }catch(_){}
      if(!rmMapLoaded) await Promise.race([loadRmMap(), sleep(1500)]);
      const eq={}, mf={}, ld={};
      (DB.get('eq_clients')||[]).forEach(c=>eq[c.id]=c);
      (DB.get('mf_clients')||[]).forEach(c=>mf[c.id]=c);
      (DB.get('leads')||[]).forEach(c=>ld[c.id]=c);
      // ek client ek din = ek row (us din ka aakhri log)
      const per={}, logged={};
      Object.values(byId).forEach(l=>{
        const seg=l.seg==='lead'?'lead':(l.seg==='mf'?'mf':'equity');
        const tb=teamBy(l), k=seg+'|'+l.client_id+(tb?'|'+tb.toUpperCase():''); logged[seg+'|'+l.client_id]=1;
        const p=per[k]=per[k]||{seg,id:l.client_id,logs:[],tb};
        p.logs.push(l);
      });
      // form se Last Call Date daali par call log nahi bana
      [['equity',eq],['mf',mf]].filter(([seg])=>vSeg==='all'||vSeg===seg).forEach(([seg,map])=>Object.values(map).forEach(c=>{
        if(seg==='mf' && exMf[c.id] && !per['mf|'+c.id]) return;
        if(String(c.last_call_date||'').slice(0,10)===date && !logged[seg+'|'+c.id]) per[seg+'|'+c.id]={seg,id:c.id,logs:[],formOnly:true};
      }));
      vRows=Object.values(per).map(p=>{
        const c=(p.seg==='equity'?eq:p.seg==='mf'?mf:ld)[p.id] || {id:p.id,name:(p.logs[0]||{}).client_name||'—',mobile:''};
        p.logs.sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
        const last=p.logs[p.logs.length-1]||{};
        let v=verify(p.seg==='lead'?'lead':p.seg, c, date, last.ts);
        if(p.tb) v=teamVerdict(p.seg,c,date,p.logs,p.tb);
        else if(p.seg==='mf') v=mfVerdict(c,date,p.logs);
        else if(p.seg!=='lead') v=withFamily(v, idx, date, famFromLogs(p.logs));   // RM ne bataya: family member se baat hui
        return {seg:p.seg, id:p.id, name:c.name||last.client_name||'—', code:c.code||'', mobile:c.mobile||'',
          rm:p.tb||(p.seg==='mf' ? mfRm(c.rm||last.rm) : (c.rm||last.rm))||'—', crm:p.tb?((p.seg==='mf'?mfRm(c.rm):c.rm)||''):'', by:last.by||(p.formOnly?'(form edit)':''), logT:last.ts?istTime(last.ts):'',
          note:last.note||'', status:last.status||'', nLogs:p.logs.length, formOnly:!!p.formOnly, v};
      }).filter(r=>!isExcl(r.rm,date) && (!myRm() || sameRm(r.rm,myRm())));   // back-office RM bahar; RM ko sirf apne clients
      const cov=idx.cov[date];
      $('pbxv-cov').innerHTML = cov
        ? `<div class="pbx-cov">📞 PBX file for this day covers <b>${cov.from.slice(0,5)} – ${cov.to.slice(0,5)}</b> · ${nf(cov.calls)} calls${cov.to<FULL_DAY_AFTER?' <span style="color:#b45309;font-weight:700">· Not the full day — calls logged after this time show ❔</span>':''}${brHtml(idx.entries.filter(e=>e.date===date),'calls')}</div>`
        : '<div class="pbx-cov warn">⚠️ No PBX file has been uploaded for this day. Please use <b>📞 PBX Import</b> first.</div>';
      // RM filter options
      const sel=$('pbxv-rm'), keep=sel.value;
      const rms=[...new Set(vRows.map(r=>r.rm).filter(Boolean))].sort();
      sel.innerHTML='<option value="">All RMs</option>'+rms.map(r=>`<option ${r===keep?'selected':''}>${esc(r)}</option>`).join('');
      renderVerify();
    }catch(e){ body.innerHTML='<div class="pbx-err">Could not load: '+esc(e.message||e)+'</div>'; }
  }
  /* ── 🏅 Mahine bhar ki verified calls RM-wise (RM Scorecard, dninvest-plus.js) ──
     Har din wahi niyam jo upar Call Verification report me hai; sirf likhe hue call log gine jaate hain. */
  async function monthStats(m, onDay, all){      // all=true → RM ke login me bhi sabhi RMs
    const idx=await getMonth(m), arch=await loadArch('call_logs',m).catch(()=>[]);
    if(!rmMapLoaded) await Promise.race([loadRmMap(), sleep(1500)]);
    _shAt=0;                                     // abhi aaye call log bhi dekho
    const by={}, S=n=>by[n]=by[n]||{n:0,ok:0,fam:0,oth:0,mob:0,try:0,bad:0,late:0,none:0,t:0,c:0,talk:0};
    const me=all?'':myRm(), days=Object.keys(idx.cov).filter(d=>d.startsWith(m)).sort(), ids={}, perDay={};
    const boSet={}, boAdd=l=>{ if(l&&l.client_id&&l.seg!=='lead'&&String(l.date||'').startsWith(m)&&BACK_OFF.includes(first1(l.by))&&!/NOT (CONNECTED|RECEIVED)|NO ANSWER/i.test(l.status||'')){ const n=String(l.by).trim().toUpperCase(); (boSet[n]=boSet[n]||new Set()).add((l.seg==='mf'?'mf|':'eq|')+l.client_id+'|'+l.date); } };
    (DB.get('call_logs')||[]).forEach(boAdd); (arch||[]).forEach(boAdd);
    const add=l=>{ if(!l||!l.client_id||l.seg==='lead'||ids[l.id]||!idx.cov[l.date]||isExcl(l.by,l.date)) return; ids[l.id]=1;
      const seg=l.seg==='mf'?'mf':'equity', D=perDay[l.date]=perDay[l.date]||{}, k=seg+'|'+l.client_id+'|'+teamBy(l).toUpperCase(); (D[k]=D[k]||[]).push(l); };
    (DB.get('call_logs')||[]).forEach(add); (arch||[]).forEach(add);
    for(const d of days){
      if(onDay) onDay(d, days);
      await sleep(0);
      _allRm=!!all; try{
      Object.keys(perDay[d]||{}).forEach(k=>{
        const mf=k.startsWith('mf|'), id=k.slice(k.indexOf('|')+1,k.lastIndexOf('|')), tb=k.slice(k.lastIndexOf('|')+1), c=(mf?mfById():eqById())[id]; if(!c) return;
        const rm=tb||(mf?mfRm(c.rm):String(c.rm||'').trim()); if(!rm || isExcl(rm,d) || (me && !sameRm(rm,me))) return;
        const logs=perDay[d][k].sort((a,b)=>String(a.ts).localeCompare(String(b.ts)));
        const v=tb ? teamVerdict(mf?'mf':'equity',c,d,logs,String(logs[0].by).trim()) : mf ? mfVerdict(c,d,logs) : withFamily(verify('equity',c,d,logs[logs.length-1].ts), idx, d, famFromLogs(logs));
        const s=S(rm.toUpperCase()); s.n++; s[v.k]++;
      });
      (idx.byDay[d]||[]).forEach(e=>{ if(isSys(e)) return; const n=agentName(e); if(!n||n==='—'||(me&&!sameRm(n,me))) return; const s=S(n.trim().toUpperCase()); s.t++; if(isConS(e.status)){ s.c++; s.talk+=e.dur_sec||0; } });
      }finally{ _allRm=false; }
    }
    return {by, days, logged:Object.fromEntries(Object.keys(boSet).map(n=>[n,boSet[n].size]))};
  }
  function renderVerify(){
    if(vTab==='orders') return renderOrders();
    const body=$('pbxv-body'); if(!body) return;
    const date=$('pbxv-date').value;
    const fr=myRm() || $('pbxv-rm').value, fk=$('pbxv-k').value;
    const idx=idxFor(date), me=myRm();
    // RM summary (sab rows par, filter se pehle)
    const sum={};
    vRows.forEach(r=>{ const s=sum[r.rm||'—']=sum[r.rm||'—']||{n:0,ok:0,fam:0,oth:0,mob:0,try:0,short:0,bad:0,late:0,none:0}; s.n++; s[r.v.k]++; if(shortInfo(r.v)) s.short++; });
    // PBX me RM ki asli calls (agent→CRM naam)
    const pbxBy={};
    (idx?idx.entries:[]).filter(e=>e.date===date && !isSys(e)).forEach(e=>{ const k=agentName(e); if((isExcl(k,date) && !isShared(e)) || (me && !sameRm(k,me))) return; const s=pbxBy[k]=pbxBy[k]||{t:0,c:0,talk:0}; s.t++; if(/connected/i.test(e.status)&&!/not connected/i.test(e.status)){ s.c++; s.talk+=e.dur_sec||0; } });
    const names=[...new Set([...Object.keys(sum),...Object.keys(pbxBy)])].filter(n=>!me||sameRm(n,me)).sort((a,b)=>(a==='—')-(b==='—')||a.localeCompare(b));
    const xO=vSeg!=='equity'||vRows.some(r=>r.v.k==='oth');       // 🔁 column sirf MF me
    const T={n:0,ok:0,fam:0,oth:0,try:0,short:0,bad:0,late:0,t:0,c:0,talk:0};
    names.forEach(n=>{ const s=sum[n]||{}, p=pbxBy[n]||{}; ['n','ok','fam','oth','try','short','bad','late'].forEach(k=>T[k]+=s[k]||0); T.t+=p.t||0; T.c+=p.c||0; T.talk+=p.talk||0; });
    let h=`<div class="pbx-stats" style="margin-top:4px">
        ${statC(T.n,'Clients called (CRM)','#0f1f3d','',!fk&&!fr)}${statC(T.ok,'✅ Verified','#0f7a45','ok',fk==='ok')}${statC(T.fam,'👪 Via family','#6d28d9','fam',fk==='fam')}${xO?statC(T.oth,'🔁 Another RM spoke','#1d4ed8','oth',fk==='oth'):''}${statC(T.try,'🟠 Attempt only','#b45309','try',fk==='try')}${statC(T.short,'⚡ Short attempt','#b91c1c','short',fk==='short')}${statC(T.bad,'❌ Not in PBX','#b91c1c','bad',fk==='bad')}${statC(T.late,'❔ Cannot verify','#64748b','late',fk==='late')}${stat(T.c,'📞 PBX connected calls','#0891b2')}
      </div>
      <div class="pbx-h">👤 RM summary — ${fmtDate(date)} <small>${me?`Your ${segTxt()} only`:`${segTxt()} only, grouped by the client’s ${vSeg==='mf'?'MF RM':'RM'} ${(x=>x.length?` · ${x.map(n=>n[0]+n.slice(1).toLowerCase()).join(' and ')} (calls from mobile) not counted`:'')(VERIFY_EXCLUDE.filter(n=>isExcl(n,date)))}`} · <b>Click any number</b> to see those clients</small></div>
      <div class="pbx-box" style="margin-bottom:6px"><table class="pbx-tbl"><thead><tr>
      <th>RM</th><th class="num">Clients called (CRM)</th><th class="num">✅ Verified</th><th class="num">👪 Via family</th>${xO?'<th class="num">🔁 Another RM</th>':''}<th class="num">🟠 Attempt only</th><th class="num">⚡ Short attempt</th><th class="num">❌ Not in PBX</th><th class="num">❔ Cannot verify</th><th class="num">PBX calls (total / connected)</th><th class="num">PBX talk time</th></tr></thead><tbody>`+
      (names.length? names.map(n=>{ const s=sum[n]||{n:0,ok:0,fam:0,try:0,short:0,bad:0,late:0}; const p=pbxBy[n]||{t:0,c:0,talk:0};
        const pct=s.n? Math.round(100*s.bad/s.n):0;
        const rn = sum[n] ? n : null;     // sirf PBX me hai (CRM me koi client nahi) — click nahi
        const cl=(v,k,st,ex)=> rn===null ? `<td class="num" style="${st||''}">${nf(v)}${ex||''}</td>` : numC(v,rn,k,st,ex);
        return `<tr${fr===n?' style="background:#eef6ff"':''}>
          <td${rn!==null&&!me?` class="pbx-clk" onclick="${pickJs(n,'')}" title="Click to see only this RM"`:''}><b>${esc(n)}</b></td>
          ${cl(s.n,'')}${cl(s.ok,'ok','color:#0f7a45;font-weight:700')}${cl(s.fam||0,'fam','color:#6d28d9;font-weight:700')}${xO?cl(s.oth||0,'oth','color:#1d4ed8;font-weight:700'):''}${cl(s.try,'try','color:#b45309')}${cl(s.short||0,'short',s.short?'color:#b91c1c;font-weight:700':'color:#64748b')}
          ${cl(s.bad,'bad',s.bad?'background:#fee2e2;color:#b91c1c;font-weight:800':'',s.bad?` <small>(${pct}%)</small>`:'')}${cl(s.late,'late','color:#64748b')}
          <td class="num">${nf(p.t)} / ${nf(p.c)}</td><td class="num">${fmtDur(p.talk)}</td></tr>`; }).join('')
      : '<tr><td colspan="11" class="pbx-empty">No data for this day</td></tr>')+`</tbody>${names.length>1?`<tfoot><tr><td>TOTAL</td>${numC(T.n,'','')}${numC(T.ok,'','ok')}${numC(T.fam,'','fam')}${xO?numC(T.oth,'','oth'):''}${numC(T.try,'','try')}${numC(T.short,'','short')}${numC(T.bad,'','bad','',T.n&&T.bad?` <small>(${Math.round(100*T.bad/T.n)}%)</small>`:'')}${numC(T.late,'','late')}<td class="num">${nf(T.t)} / ${nf(T.c)}</td><td class="num">${fmtDur(T.talk)}</td></tr></tfoot>`:''}</table></div>`;
    const kOk = r => !fk || (fk==='short' ? !!shortInfo(r.v) : r.v.k===fk);
    const list=vRows.filter(r=>(!fr||r.rm===fr)&&kOk(r))
      .sort((a,b)=>({bad:0,try:1,oth:1.5,late:2,fam:3,ok:4,none:5}[a.v.k]-{bad:0,try:1,oth:1.5,late:2,fam:3,ok:4,none:5}[b.v.k]) || String(a.rm).localeCompare(String(b.rm)));
    h+=`<div class="pbx-h" id="pbxv-listh">📋 Clients (${list.length})${filtHtml(fr,me)}</div>
      <div class="pbx-box scroll" style="max-height:48vh"><table class="pbx-tbl"><thead><tr>
      <th>Result</th><th>Client</th><th>Code / Mobile</th><th>RM</th><th>Logged by</th><th>Log time</th><th>RM note</th><th>PBX calls that day</th></tr></thead><tbody>`+
      (list.length? list.map(r=>{ const vi=VI[r.v.k];
        return `<tr style="background:${vi.bg}">
          <td style="white-space:nowrap;color:${vi.col};font-weight:700" title="${esc(verTip(r.v))}">${vi.ic||'—'} ${vi.lbl}${(()=>{ const sh=shortInfo(r.v); return sh?`<br><small style="color:#b91c1c;font-weight:700;white-space:normal">${shortTxt(sh)}</small>`:''; })()}${r.v.fams?`<br><small style="font-weight:600;color:#6d28d9;white-space:normal">👪 RM spoke to: ${esc(r.v.fams.map(f=>f.name||f.mobile).join(', '))}${r.v.k==='fam'?'':' — no PBX call with them either'}</small>`:''}</td>
          <td><a href="#" onclick="event.preventDefault();${r.seg==='lead'?`viewLeadCalls('${r.id}')`:`viewClient('${r.id}','${r.seg}')`}" style="color:var(--navy);font-weight:700">${esc(r.name)}</a><span class="pbx-tag">${r.seg==='equity'?'EQ':r.seg==='mf'?'MF':'Lead'}</span></td>
          <td>${esc(r.code||'')}${r.code&&r.mobile?'<br>':''}<small>${esc(r.mobile||'')}</small></td>
          <td><b>${esc(r.rm||'—')}</b>${r.crm&&!sameRm(r.crm,r.rm)?`<br><small style="color:#64748b">client of ${esc(r.crm)}</small>`:''}</td>
          <td>${esc(r.by||'—')}${r.nLogs>1?` <small>(${r.nLogs} logs)</small>`:''}</td>
          <td>${r.formOnly?'<small style="color:#64748b">form edit</small>':esc((r.logT||'').slice(0,5))}</td>
          <td style="max-width:260px">${esc(r.status?r.status+' — ':'')}${esc(r.note||'')}</td>
          <td>${callList(r.v.calls)}</td></tr>`;}).join('')
      : '<tr><td colspan="8" class="pbx-empty">No records</td></tr>')+`</tbody></table></div>`;
    body.innerHTML=h;
  }
  function callLine(e,extra,ln){ return `<span style="${extra||''}">${esc((e.time||'').slice(0,5))} ${e.dir==='Incoming'?'⬇️':'⬆️'} ${esc(agentName(e))}${ln&&offNo(e)?` <b style="color:#0e7490;white-space:nowrap" title="Office number / line used for this call">☎ ${esc(offNo(e))}</b>`:''}${e._fz?` <span style="background:#fef3c7;color:#92400e;border-radius:6px;padding:0 5px;font-size:.66rem;font-weight:700;white-space:nowrap" title="The voice logger saved only ${esc(String(e.number))}. Matched by: last ${e._fz} digits + this RM’s line + CRM update after the call.">≈ last ${e._fz} digits</span>`:''} · ${esc(e.dur||'')} · <span style="color:${isConS(e.status)?'#0f7a45':'#b91c1c'}">${esc(e.status)}</span>${(!isConS(e.status)&&e.ring_sec!=null)?` <small style="color:#b91c1c" title="Call start to call end — how long the system tried. Not talk time.">(attempt ${e.ring_sec}s${isC2C(e)?', click-to-call':''})</small>`:''}${e._via?` · <b style="color:#6d28d9">👪 ${esc(e._via)}</b>`:''}</span>`; }
  function callList(calls,max){
    max=max||4; if(!calls||!calls.length) return '—';
    const shown=calls.slice(0,max), more=calls.length-shown.length;
    return shown.map(e=>callLine(e,'',true)).join('<br>')+(more>0?`<br><small style="color:#64748b" title="${esc(calls.slice(max).map(e=>`${(e.time||'').slice(0,5)} ${agentName(e)}${lineTx(e)} ${e.dur||''} ${e.status}`).join('\n'))}">+${more} more call(s)</small>`:'');
  }
  function exportVerify(){
    if(vTab==='orders') return exportOrders();
    const date=$('pbxv-date').value;
    const fr=myRm() || $('pbxv-rm').value, fk=$('pbxv-k').value;
    const list=vRows.filter(r=>(!fr||r.rm===fr)&&(!fk || (fk==='short' ? !!shortInfo(r.v) : r.v.k===fk)));
    const byLbl={}; Object.values(VI).forEach(v=>{ byLbl[v.lbl]=v.xl; });
    const col=v=>byLbl[v]||null;
    dnXlsx('Call_Verification_'+(vSeg==='equity'?'':vSeg==='mf'?'MF_':'Equity_MF_')+date+'.xlsx',`Call Verification (${segTxt()}) — RM call log vs PBX — `+fmtDate(date),
      [{header:'Result',width:28,color:col},{header:'Client',width:28},{header:'Segment',width:8},{header:'Code',width:11},{header:'Mobile',width:13},{header:'RM',width:12},{header:'Logged By',width:12},{header:'Log Time',width:9},{header:'Call Status',width:12},{header:'RM Note',width:40},{header:'Spoke to (family)',width:22},{header:'PBX Calls',width:50}],
      list.map(r=>[VI[r.v.k].lbl, r.name, r.seg==='equity'?'EQ':r.seg==='mf'?'MF':'Lead', r.code, r.mobile, r.rm, r.by, r.formOnly?'form edit':(r.logT||'').slice(0,5), r.status, r.note, (r.v.fams||[]).map(f=>f.name||f.mobile).join(', '),
        (r.v.calls||[]).map(e=>`${(e.time||'').slice(0,5)} ${e.dir} ${agentName(e)}${lineTx(e)} ${e.dur||''} ${e.status}`).join(' | ')]));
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
    try:  {ic:'🟠', col:'#b45309', bg:'#fffbeb', chip:'#fef3c7', lbl:'Only missed call before order', xl:{bg:'FFFFEB9C',font:'FF9C6500'}},
    after:{ic:'⏱️', col:'#6d28d9', bg:'#f5f3ff', chip:'#ede9fe', lbl:'Call only after order',        xl:{bg:'FFE4DFEC',font:'FF5B21B6'}},
    bad:  {ic:'❌', col:'#b91c1c', bg:'#fef2f2', chip:'#fee2e2', lbl:'No call with client',          xl:{bg:'FFFFC7CE',font:'FF9C0006'}},
    late: {ic:'❔', col:'#64748b', bg:'#f8fafc', chip:'#f1f5f9', lbl:'Cannot verify yet',            xl:null},
    none: {ic:'',   col:'#94a3b8', bg:'#ffffff', chip:'#f8fafc', lbl:'No PBX file for this day',     xl:null}
  };
  const toSec = t => { const m=String(t||'').match(/(\d+):(\d+)(?::(\d+))?/); return m ? (+m[1])*3600+(+m[2])*60+(+(m[3]||0)) : null; };
  const gapTxt = s => { s=Math.max(0,Math.round(s)); const h=Math.floor(s/3600), m=Math.floor((s%3600)/60); return h?`${h}h ${m}m`:m?`${m} min`:`${s}s`; };
  const isCon = e => /connected/i.test(e.status) && !/not connected/i.test(e.status);
  const isExec = o => /execut/i.test(o.status||'');
  const isNonReco = o => /(non|not|un)[\s-]*reconcil/i.test(o.reco||'');
  const nrPending = r => isNonReco(r) && !noteOf(r);      // Call ID / Remark abhi nahi likha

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
        await Promise.race([loadRmMap(), sleep(4000)]);
        const days=[...new Set(list.map(o=>o.date))].sort(), lastD=days[days.length-1];
        const sc=scanBr(wb,f.name);
        const old=sc.br!==null ? null : await loadArch(OKEY,lastD.slice(0,7),null,{fresh:true}).catch(()=>null);   // sirf branch poochhni ho tab
        const br=sc.br!==null ? sc.br : await askBranch(f.name, `${sc.mixed?'⚠️ Both 437 and 1278 were found in this file.<br>':''}${nf(list.length)} orders · ${days.map(d=>fmtDate(d)).join(', ')}`, old?brStat(old.filter(o=>o.date===lastD)):null);
        if(br===null){ toast('Upload cancelled — nothing was saved'); runOrders(); return; }
        body.innerHTML=`<div class="pbx-load"><div class="pbx-spin"></div> Saving ${nf(list.length)} orders…</div>`;
        await window.waitForFdb(8000);
        if(!window.fdb) throw new Error('Could not connect to the server — please check the internet');
        const u=cur(), now=new Date().toISOString();
        list.forEach(o=>{ o.uploaded_by=u?u.name:''; o.uploaded_at=now; o.br=br; });
        const up=await upsertArch(OKEY, list, mergeOrders);   // same order = update (naya broker status), naya = add
        const dates=[...new Set(list.map(o=>o.date))].sort();
        $('pbxv-date').value=dates[dates.length-1];
        toast(`✅ ${BR.names[br]}: Orders saved for ${dates.map(d=>fmtDate(d)).join(', ')} — ${nf(up.added)} new, ${nf(up.updated)} already saved (updated).`,'success');
        runOrders(false, true);
      }catch(err){ console.log(err); body.innerHTML='<div class="pbx-err">❌ Could not save the file: '+esc(err.message||err)+'</div>'; }
    };
    reader.onerror=()=>{ body.innerHTML='<div class="pbx-err">❌ Could not open this file.</div>'; };
    reader.readAsArrayBuffer(f);
  }

  /* ── 📝 Non Reconciled: Call ID + Remark (21-Dec-2026, Dilip) ────────────
     Broker ne order "Non Reconciled" bataya → RM / admin yahan wo Call ID likhe jis
     call par client se baat hui (broker portal me reconcile karne ke liye) + remark.
     Alag doc me: crm_data/trade_reco_notes_<YYYY-MM> {notes:{<orderKey>:{call_id,remark,by,at}}}
     — order file dobara upload ho to bhi note nahi mitega. */
  const NOTE_DOC = m => 'trade_reco_notes_'+m;
  const noteKey = r => String((r.order_id||'')+'_'+(r.date||'')+'_'+String(r.time||'').replace(/\D/g,'')).replace(/[^\w]/g,'_');
  const notesMem = {};              // month → {key: note}
  async function loadNotes(m, force){
    if(notesMem[m] && !force) return notesMem[m];
    try{ await window.waitForFdb(8000); const d=await fdb.collection('crm_data').doc(NOTE_DOC(m)).get(); notesMem[m]=(d.exists && d.data().notes) || {}; }
    catch(e){ console.log('reco notes load err',e); notesMem[m]=notesMem[m]||{}; }
    return notesMem[m];
  }
  const noteOf = r => (notesMem[String(r.date||'').slice(0,7)]||{})[noteKey(r)] || null;
  function noteHtml(r, nr){
    const n=noteOf(r), k=esc(noteKey(r));
    const btn = `<button type="button" onclick="PBX._note('${k}')" style="margin-top:4px;border:1px solid #c2600a;background:#fff7ed;color:#c2600a;border-radius:6px;padding:2px 8px;font-size:.68rem;font-weight:700;cursor:pointer">${n?'✏️ Edit':'✏️ Add Call ID / Remark'}</button>`;
    if(!n) return nr ? '<br>'+btn : '';
    return `<div style="margin-top:4px;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:4px 7px;white-space:normal;max-width:240px;font-size:.7rem;line-height:1.35">
      ${n.call_id?`📞 <b>Call ID ${esc(n.call_id)}</b><br>`:''}${n.remark?`💬 ${esc(n.remark)}<br>`:''}<small style="color:#64748b">— ${esc(n.by||'')}${n.at?', '+esc(fmtDate(String(n.at).slice(0,10))):''}</small></div>${btn}`;
  }
  function openNote(key){
    const r=(oRows||[]).find(x=>noteKey(x)===key); if(!r) return;
    const n=noteOf(r)||{};
    let d=$('pbxNoteModal');
    if(!d){ d=document.createElement('div'); d.className='modal-overlay'; d.id='pbxNoteModal'; d.style.zIndex='100000';
      d.onclick=e=>{ if(e.target===d) d.classList.remove('open'); }; document.body.appendChild(d); }
    const calls=(r.v.calls||[]).filter(e=>realId(e));
    const chips = calls.length ? calls.map(e=>`<button type="button" onclick="document.getElementById('pbxNoteCid').value='${esc(e.call_id)}'" style="display:block;width:100%;text-align:left;margin:3px 0;padding:5px 8px;border:1px solid ${isConS(e.status)?'#86efac':'#e2e8f0'};background:${isConS(e.status)?'#f0fdf4':'#fff'};border-radius:6px;cursor:pointer;font-size:.74rem">
        <b>${esc(e.call_id)}</b> · ${esc((e.time||'').slice(0,5))} ${e.dir==='Incoming'?'⬇️':'⬆️'} ${esc(agentName(e))} · ${esc(e.dur||'')} · <span style="color:${isConS(e.status)?'#0f7a45':'#b91c1c'}">${esc(e.status)}</span></button>`).join('')
      : '<div style="font-size:.74rem;color:#64748b">No PBX call with a Call ID was found for this client on this day — type the Call ID yourself.</div>';
    d.innerHTML=`<div class="modal" style="width:min(520px,96vw)"><div class="modal-hdr"><h3>📝 Non Reconciled — Call ID &amp; Remark</h3><button class="modal-close" onclick="document.getElementById('pbxNoteModal').classList.remove('open')">×</button></div>
      <div class="modal-body">
        <div style="font-size:.8rem;margin-bottom:10px;color:#334155"><b>${esc(r.name||'Not in CRM')}</b> (${esc(r.code)}) · ${esc((r.time||'').slice(0,5))} · ${ordTxt(r)} · Broker: <b style="color:#c2600a">${esc(r.reco||'—')}</b></div>
        <div class="form-field"><label>Call ID</label><input id="pbxNoteCid" type="text" inputmode="numeric" value="${esc(n.call_id||'')}" placeholder="e.g. 1234567"></div>
        <div style="font-size:.72rem;color:#64748b;margin:6px 0 2px">Tap a call to use its ID (green = connected):</div>
        <div style="max-height:170px;overflow:auto">${chips}</div>
        <div class="form-field" style="margin-top:10px"><label>Remark</label><textarea id="pbxNoteRmk" rows="2" placeholder="e.g. Client called from wife's mobile / spoke at 09:18">${esc(n.remark||'')}</textarea></div>
      </div>
      <div class="modal-footer">
        ${(n.call_id||n.remark)?`<button class="btn btn-outline" style="color:#b91c1c;margin-right:auto" onclick="PBX._noteSave('${esc(key)}',true)">🗑️ Clear</button>`:''}
        <button class="btn btn-outline" onclick="document.getElementById('pbxNoteModal').classList.remove('open')">Cancel</button>
        <button class="btn btn-success" onclick="PBX._noteSave('${esc(key)}')">💾 Save</button>
      </div></div>`;
    d.classList.add('open');
    setTimeout(()=>{ const i=$('pbxNoteCid'); if(i) i.focus(); },50);
  }
  async function saveNote(key, clear){
    const r=(oRows||[]).find(x=>noteKey(x)===key); if(!r) return;
    const m=String(r.date||'').slice(0,7);
    const cid=clear?'':String(($('pbxNoteCid')||{}).value||'').trim();
    const rmk=clear?'':String(($('pbxNoteRmk')||{}).value||'').trim().slice(0,300);
    if(!clear && !cid && !rmk){ if(typeof toast==='function') toast('Enter a Call ID or a remark','error'); return; }
    if(cid && !/^\d{3,}$/.test(cid)){ if(typeof toast==='function') toast('Call ID should be numbers only','error'); return; }
    const val = clear ? firebase.firestore.FieldValue.delete()
      : {call_id:cid, remark:rmk, by:(CU&&CU.name)||'', at:new Date().toISOString(), order_id:String(r.order_id||''), code:String(r.code||''), rm:String(r.rm||'')};
    try{
      await window.waitForFdb(8000);
      await fdb.collection('crm_data').doc(NOTE_DOC(m)).set({notes:{[key]:val}},{merge:true});
      notesMem[m]=notesMem[m]||{};
      if(clear) delete notesMem[m][key]; else notesMem[m][key]=val;
      const d=$('pbxNoteModal'); if(d) d.classList.remove('open');
      if(typeof toast==='function') toast(clear?'Removed':'✅ Saved — '+(r.name||r.code),'success');
      renderOrders();
    }catch(e){ if(typeof toast==='function') toast('Could not save: '+(e.message||e),'error'); }
  }

  async function runOrders(quiet, fresh){
    const date=$('pbxv-date').value; if(!date) return;
    const body=$('pbxv-body');
    if(quiet!==true) body.innerHTML='<div class="pbx-load"><div class="pbx-spin"></div> Loading orders and PBX calls…</div>';
    try{
      const m=date.slice(0,7);
      const [idx, list] = await Promise.all([getMonth(m,true), loadArch(OKEY,m,onArchUpdate,{fresh:!!fresh}), loadNotes(m, !!fresh || quiet!==true)]);
      if(!rmMapLoaded) await Promise.race([loadRmMap(), sleep(1500)]);
      const byCode={}; (DB.get('eq_clients')||[]).forEach(c=>{ if(c.code) byCode[normCode(c.code)]=c; });
      const dayList=mergeOrders((list||[]).filter(o=>o.date===date));   // purana double ho to bhi ek hi baar gino
      if(canUse() && !cleaned[m] && mergeOrders(list||[]).removed) autoCleanMonth(m).then(ok=>{ if(ok){ dropArch(OKEY); dropArch(KEY); runOrders(true,true); } });
      oRows=dayList.map(o=>{
        const c=byCode[normCode(o.code)]||null;
        return {...o, cid:c?c.id:'', name:c?(c.name||'—'):'', mobile:c?(c.mobile||''):'', rm:c?(c.rm||'—'):'—', v:orderVerdict(o,c,idx)};
      }).filter(r=>!isExcl(r.rm,date) && (!myRm() || sameRm(r.rm,myRm())));
      const cov=idx.cov[date];
      $('pbxv-cov').innerHTML =
        (dayList.length ? `<div class="pbx-cov">📑 Order-call file for this day · <b>${nf(dayList.length)}</b> orders${brHtml(dayList,'orders')}</div>` : `<div class="pbx-cov warn">⚠️ No order-call file has been uploaded for this day.${canUse()?' Use <b>⬆️ Upload order-call file</b>.':''}</div>`) +
        (cov ? `<div class="pbx-cov">📞 PBX file for this day covers <b>${cov.from.slice(0,5)} – ${cov.to.slice(0,5)}</b> · ${nf(cov.calls)} calls${cov.to<FULL_DAY_AFTER?' <span style="color:#b45309;font-weight:700">· Not the full day — later orders show ❔</span>':''}${brHtml(idx.entries.filter(e=>e.date===date),'calls')}</div>`
             : '<div class="pbx-cov warn">⚠️ No PBX call file has been uploaded for this day. Please use <b>📞 PBX Import</b> first.</div>');
      const sel=$('pbxv-rm'), keep=sel.value;
      const rms=[...new Set(oRows.map(r=>r.rm).filter(Boolean))].sort();
      sel.innerHTML='<option value="">All RMs</option>'+rms.map(r=>`<option ${r===keep?'selected':''}>${esc(r)}</option>`).join('');
      renderOrders();
    }catch(e){ body.innerHTML='<div class="pbx-err">Could not load: '+esc(e.message||e)+'</div>'; }
  }

  function orderFilter(){
    const fr=myRm() || $('pbxv-rm').value, fk=$('pbxv-k').value, ex=$('pbxv-exec').checked;
    return oRows.filter(r=>(!fr||r.rm===fr) && (!ex||isExec(r)) && (!fk || (fk==='nonreco'?isNonReco(r):fk==='nrpend'?nrPending(r):fk==='late'?(r.v.k==='late'||r.v.k==='none'):r.v.k===fk)));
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
    base.forEach(r=>{ const s=sum[r.rm]=sum[r.rm]||{n:0,ok:0,try:0,after:0,bad:0,late:0,none:0,nr:0,np:0,cl:new Set()}; s.n++; s[r.v.k]++; if(isNonReco(r)) s.nr++; if(nrPending(r)) s.np++; s.cl.add(r.code); });
    const names=Object.keys(sum).sort((a,b)=>(a==='—')-(b==='—')||a.localeCompare(b));
    const T={n:0,ok:0,try:0,after:0,bad:0,late:0,nr:0,np:0,cl:new Set()};
    names.forEach(n=>{ const s=sum[n]; ['n','ok','try','after','bad','nr','np'].forEach(k=>T[k]+=s[k]); T.late+=s.late+s.none; s.cl.forEach(c=>T.cl.add(c)); });
    const tot=base.length, okN=base.filter(r=>r.v.k==='ok').length, badN=base.filter(r=>r.v.k==='bad').length, aftN=base.filter(r=>r.v.k==='after').length, nrN=base.filter(isNonReco).length;
    const fk=$('pbxv-k').value;
    let h=`<div class="pbx-stats" style="margin-top:4px">
        ${statC(tot,'Orders','#0f1f3d','',!fk&&!fr)}${statC(okN,'✅ Call before order','#0f7a45','ok',fk==='ok')}${statC(aftN,'⏱️ Call only after','#6d28d9','after',fk==='after')}${statC(badN,'❌ No call with client','#b91c1c','bad',fk==='bad')}${statC(nrN,'⚠️ Broker: Non Reconciled','#c2600a','nonreco',fk==='nonreco')}${nrN?statC(T.np,'⏳ Non-reco: Call ID / Remark pending','#b91c1c','nrpend',fk==='nrpend'):''}
      </div>
      <div class="pbx-h">👤 RM summary — ${fmtDate(date)} <small>${me?'Your clients’ orders only':'Grouped by the client’s RM'} · <b>Click any number</b> to see those orders</small></div>
      <div class="pbx-box" style="margin-bottom:6px"><table class="pbx-tbl"><thead><tr>
      <th>RM</th><th class="num">Orders</th><th class="num">Clients</th><th class="num">✅ Call before</th><th class="num">🟠 Missed only</th><th class="num">⏱️ Call after</th><th class="num">❌ No call</th><th class="num">❔ Cannot verify</th><th class="num">⚠️ Broker non-reco</th><th class="num">⏳ Non-reco pending</th></tr></thead><tbody>`+
      (names.length ? names.map(n=>{ const s=sum[n]; const pct=s.n?Math.round(100*s.bad/s.n):0;
        return `<tr${fr===n?' style="background:#eef6ff"':''}><td${!me?` class="pbx-clk" onclick="${pickJs(n,'')}" title="Click to see only this RM"`:''}><b>${esc(n)}</b></td>
          ${numC(s.n,n,'')}${numC(s.cl.size,n,'')}${numC(s.ok,n,'ok','color:#0f7a45;font-weight:700')}${numC(s.try,n,'try','color:#b45309')}
          ${numC(s.after,n,'after','color:#6d28d9')}${numC(s.bad,n,'bad',s.bad?'background:#fee2e2;color:#b91c1c;font-weight:800':'',s.bad?` <small>(${pct}%)</small>`:'')}
          ${numC(s.late+s.none,n,'late','color:#64748b')}${numC(s.nr,n,'nonreco',s.nr?'color:#c2600a;font-weight:700':'')}${numC(s.np,n,'nrpend',s.np?'background:#fee2e2;color:#b91c1c;font-weight:800':'')}</tr>`; }).join('')
      : '<tr><td colspan="10" class="pbx-empty">No orders for this day</td></tr>')+`</tbody>${names.length>1?`<tfoot><tr><td>TOTAL</td>${numC(T.n,'','')}${numC(T.cl.size,'','')}${numC(T.ok,'','ok')}${numC(T.try,'','try')}${numC(T.after,'','after')}${numC(T.bad,'','bad','',T.n&&T.bad?` <small>(${Math.round(100*T.bad/T.n)}%)</small>`:'')}${numC(T.late,'','late')}${numC(T.nr,'','nonreco')}${numC(T.np,'','nrpend')}</tr></tfoot>`:''}</table></div>`;
    const ord={bad:0,after:1,try:2,late:3,none:4,ok:5};
    const list=orderFilter().sort((a,b)=>(ord[a.v.k]-ord[b.v.k]) || String(a.time).localeCompare(String(b.time)));
    const rowHtml = r=>{ const vi=OI[r.v.k];
        const gap = r.v.k==='ok' ? (r.v.gap>0?`${gapTxt(r.v.gap)} before`:'at order time') : r.v.k==='after' ? `${gapTxt(r.v.gap)} after` : '';
        const nr=isNonReco(r), mobNo=/^no$/i.test(r.reg_mob);
        return `<tr style="background:${nr?'#fff7ed;box-shadow:inset 4px 0 0 #c2600a':vi.bg}">
          <td style="white-space:nowrap;color:${vi.col};font-weight:700">${vi.ic||'—'} ${vi.lbl}${gap?`<br><small style="font-weight:600;color:#64748b">${gap}</small>`:''}</td>
          <td style="white-space:nowrap">${esc((r.time||'').slice(0,5))}</td>
          <td>${r.cid?`<a href="#" onclick="event.preventDefault();viewClient('${r.cid}','equity')" style="color:var(--navy);font-weight:700">${esc(r.name)}</a>`:'<i style="color:#64748b">Not in CRM</i>'}<br><small style="color:#64748b">${esc(r.code)}${r.mobile?' · '+esc(r.mobile):''}</small></td>
          <td><b>${esc(r.rm)}</b></td>
          <td>${ordTxt(r)}<br><small style="color:#64748b">${esc(r.exch)} · ${esc(r.terminal)}</small></td>
          <td>${esc(r.status)}</td>
          <td style="white-space:nowrap"><span class="pbx-pill ${nr?'pbx-no':'pbx-ok'}">${esc(r.reco||'—')}</span>${mobNo?'<br><small style="color:#c2600a;font-weight:700">Call not from registered mobile</small>':''}${noteHtml(r,nr)}</td>
          <td>${callsHtml(r)}</td></tr>`; };
    const table = (rows,mh) => `<div class="pbx-box scroll" style="max-height:${mh}"><table class="pbx-tbl"><thead><tr>
      <th>Result</th><th>Order time</th><th>Client</th><th>RM</th><th>Order</th><th>Order status</th><th>Broker check</th><th>PBX calls around the order</th></tr></thead><tbody>`+
      (rows.length ? rows.map(rowHtml).join('') : '<tr><td colspan="8" class="pbx-empty">No orders</td></tr>')+`</tbody></table></div>`;
    // 22-Dec-2026: Non Reconciled ALAG list me, sabse upar (jinka Call ID / Remark baaki hai wo pehle)
    const nrL=list.filter(isNonReco).sort((a,b)=>nrPending(b)-nrPending(a)), okL=list.filter(r=>!isNonReco(r)), np=nrL.filter(nrPending).length;
    h+=`<div class="pbx-h" id="pbxv-listh">📋 Orders (${list.length})${filtHtml(fr,me)} <small>★ = call the broker matched to this order</small></div>`;
    if(nrL.length) h+=`<div class="pbx-h" style="color:#c2600a">⚠️ Non Reconciled by broker (${nrL.length}) <small>${np?`<b style="color:#b91c1c">⏳ ${np} pending</b> — add Call ID / Remark`:'✅ Call ID / Remark added for all'}${nrL.length-np&&np?` · ✅ ${nrL.length-np} done`:''}</small></div>`+table(nrL,'46vh');
    if(okL.length || !nrL.length) h+=(nrL.length?`<div class="pbx-h" style="margin-top:14px">📋 Other orders (${okL.length})</div>`:'')+table(okL,'52vh');
    body.innerHTML=h;
  }
  function exportOrders(){
    const date=$('pbxv-date').value; const list=orderFilter().sort((a,b)=>isNonReco(b)-isNonReco(a) || nrPending(b)-nrPending(a) || String(a.time).localeCompare(String(b.time)));   // Non Reconciled sabse upar
    const byLbl={}; Object.values(OI).forEach(v=>{ byLbl[v.lbl]=v.xl; });
    dnXlsx('Orders_vs_Calls_'+date+'.xlsx','Orders vs PBX Calls — '+fmtDate(date),
      [{header:'Result',width:28,color:v=>byLbl[v]||null},{header:'Gap',width:12},{header:'Order Time',width:10},{header:'Client',width:26},{header:'Code',width:11},{header:'RM',width:12},{header:'Buy/Sell',width:8},{header:'Script',width:22},{header:'Qty',width:8},{header:'Rate',width:10},{header:'Order Status',width:14},{header:'Exchange',width:11},{header:'Terminal',width:12},{header:'Broker Reco',width:16,color:v=>isNonReco({reco:v})?{bg:'FFFCD5B4',font:'FF9C3A00'}:null},{header:'Registered Mobile',width:10},{header:'Broker Call IDs',width:22},{header:'Call ID (added)',width:14},{header:'Remark',width:30},{header:'Added By',width:12},{header:'PBX Calls',width:55}],
      list.map(r=>[OI[r.v.k].lbl, r.v.k==='ok'?(r.v.gap>0?gapTxt(r.v.gap)+' before':'at order time'):r.v.k==='after'?gapTxt(r.v.gap)+' after':'',
        (r.time||'').slice(0,5), r.name||'Not in CRM', r.code, r.rm, r.side==='B'?'Buy':r.side==='S'?'Sell':r.side, r.script, r.qty, r.rate, r.status, r.exch, r.terminal, r.reco, r.reg_mob, (r.call_ids||[]).join(', '),
        (noteOf(r)||{}).call_id||'', (noteOf(r)||{}).remark||'', (noteOf(r)||{}).by||'',
        (r.v.calls||[]).map(e=>`${(e.time||'').slice(0,5)} ${e.dir} ${agentName(e)} ${e.dur||''} ${e.status}`).join(' | ')]));
  }

  // viewClient (dninvest-app-1.js) ko wrap karke PBX section jodte hain —
  // app-1.js me koi badlav nahi chahiye.
  /* ── 3) Equity + MF table filter — PBX status (18-Dec-2026, Dilip; MF 31-Dec) ──
     "Last Call" ke paas jo ✅ / 👪 / 🟠 / ❌ / ❔ icon hai, usi se clients
     filter karo. Dropdown: #eq-pbx / #mf-pbx (index.html, Badges ke bagal me).
     CRM ke column-filter (CF.applyEq / CF.applyMf) ko wrap kiya hai — isliye client count,
     pagination aur Export sab isi filter ko maante hain; app-1/app-2 me koi
     badlav nahi. Jis mahine ka PBX data abhi load nahi hua, wo pehle load
     hota hai aur phir list apne-aap dobara banti hai. */
  const reFilter = t => { try{ t==='mf' ? filterMf() : filterEq(); }catch(_){} };
  const pbxFilterOn = t => { const f=$(t+'-pbx'); return !!(f && f.value && canSee()); };
  let pbxMonthsP=null, pbxMonthsAt=0; const pfLoading={};
  function pbxMonthSet(){
    if(!pbxMonthsP || Date.now()-pbxMonthsAt>300000){
      pbxMonthsAt=Date.now();
      pbxMonthsP=(async()=>{ try{ await window.waitForFdb(8000); const l=await DB.listLogMonths(KEY); return new Set((l||[]).map(x=>x.month)); }catch(e){ return null; } })();
    }
    return pbxMonthsP;
  }
  function pbxStatusOf(seg, c, logs){
    const d=String(c.last_call_date||'').slice(0,10);
    if(!d) return 'none';
    if(!idxFor(d)) return null;            // data abhi load nahi
    if(seg==='mf' && needMfLogs(d,logs,new Set())) return null;
    return rowVerdict(seg,c,d,logs).k;
  }
  function filterData(t, data){
    const sel=$(t+'-pbx'); const f=sel?sel.value:'';
    if(!f || !canSee() || !Array.isArray(data)) return data;
    const logs=latestLogTs(), need=new Set();
    const out=data.filter(c=>{
      const k=pbxStatusOf(t==='mf'?'mf':'equity',c,logs);
      if(k===null){ need.add(String(c.last_call_date).slice(0,7)); return false; }
      return k===f;
    });
    if(sel){ sel.style.boxShadow='0 0 0 2px '+((VI[f]||{}).col||'#0891b2'); sel.style.fontWeight='700'; }
    if(need.size && !pfLoading[t]){
      pfLoading[t]=true;
      setTimeout(()=>{ const rc=$(t+'-count'); if(rc && pfLoading[t]) rc.textContent='⏳ Loading PBX data…'; },0);   // table ki apni ginti ke baad
      pbxMonthSet().then(set=>{
        const ms=[...need];
        // jis mahine ka PBX data hai hi nahi, use khaali maan lo (baar-baar fetch na ho)
        if(set) ms.filter(m=>!set.has(m)).forEach(m=>{ if(!monthCache[m]) monthCache[m]={at:Date.now(), idx:buildIdx([])}; });
        const lg = t==='mf' ? ms.filter(m=>ms.length && m<=String(logs.__min).slice(0,7)).map(getMfLogs) : [];
        return Promise.all(ms.filter(m=>!set || set.has(m)).map(m=>getMonth(m)).concat(lg));
      }).catch(e=>console.log('pbx filter load err',e))
        .then(()=>{ pfLoading[t]=false; if(pbxFilterOn(t)) reFilter(t); });
    }
    return out;
  }
  function pbxFilterChanged(t){
    t = t==='mf' ? 'mf' : 'eq';
    const sel=$(t+'-pbx'); if(sel && !sel.value){ sel.style.boxShadow=''; sel.style.fontWeight=''; }
    reFilter(t);
  }
  function hookEqFilter(){
    if(typeof CF==='undefined' || !CF || typeof CF.applyEq!=='function') return false;
    if(CF.applyEq.__pbx) return true;
    [['eq','applyEq'],['mf','applyMf']].forEach(([t,fn])=>{
      const orig=CF[fn]; if(typeof orig!=='function') return;
      const wrapped=function(){ return filterData(t, orig.apply(this,arguments)); };
      wrapped.__pbx=true; CF[fn]=wrapped;
    });
    // ✕ Reset button PBX filter bhi saaf kare
    if(typeof window.resetFilters==='function' && !window.resetFilters.__pbx){
      const or=window.resetFilters;
      const rw=function(t){ if(t==='eq'||t==='mf'){ const f=$(t+'-pbx'); if(f){ f.value=''; f.style.boxShadow=''; f.style.fontWeight=''; } } return or.apply(this,arguments); };
      rw.__pbx=true; window.resetFilters=rw;
    }
    return true;
  }
  if(!hookEqFilter()){ const t=setInterval(()=>{ if(hookEqFilter()) clearInterval(t); },500); setTimeout(()=>clearInterval(t),20000); }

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

  return {open,handleFile,doImport,setAgent,exportUnmatched,loadHistory,pbxFilterChanged,_filterEqData:d=>filterData('eq',d),
          openVerify,runVerify,renderVerify,exportVerify,setTab,setSeg,handleOrderFile,pick,_checkShort:checkShort,_note:openNote,_noteSave:saveNote,
          _pick:()=>$('pbx-file').click(), _br:i=>{ pvBr=i; paintBr(); }, _brName:renameBr,
          _tab:t=>{ pvTab=t; pvAll=false; renderList(); },
          _all:()=>{ pvAll=true; renderList(); },
          monthStats, _parseRow:parseRow,_verify:verify,_getMonth:getMonth,_decorate:decorate};
})();
