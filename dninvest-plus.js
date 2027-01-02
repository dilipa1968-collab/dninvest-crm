/* ═══════════════════════════════════════════════════════════════════════════
   ➕ DN PLUS (2-Jan-2027, Dilip) — ek hi file me 7 cheezein:
     1. 💾 Roz ka apne-aap backup   (Admin login → Firestore me compressed copy, jaanch, alert)
     2. 🔔 SIP Alerts               (khatam hone wali + pichhli report ke baad band hui SIP)
     3. 🎯 Cross-sell               (kis client ke paas kya nahi hai)
     4. 👨‍👩‍👧 Family Groups            (same mobile / email / minor PAN / call log ka family member)
     5. 🏅 RM Scorecard             (verified calls, talk time, SIP, demat, brokerage, attendance)
     6. 🔄 Buddy cover              (RM Absent → uske clients apne-aap buddy ko, sirf usi din)
     7. ☀️ My Day                   (aaj ka saara kaam ek hi list me)

   Firestore (sab crm_data me — naye rules ki zaroorat nahi):
     bkp_index, bkp_<id>_p1..pN   → backup (gzip, Blob)
     sip_closed                   → {data:[band hui SIP]}
     family_groups                → {data:{add:{id:{a,b}}, cut:{ref:..}, names:{ref:naam}}}
     plus_marks                   → {data:{key:'S|kisne|kab'}}   (handled / not interested)
     buddy_cfg                    → {data:{on, pairs:[[a,b]]}}
   Page aur menu isi file se bante hain; index.html me sirf <script> line hai.
   Depends on app-1/app-2/pbx globals: DB, CU, fdb, today, fmtDate, fmtNum, toast …
   ═══════════════════════════════════════════════════════════════════════════ */
window.PLUS=(function(){
  const $=id=>document.getElementById(id);
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const js=s=>esc(String(s==null?'':s).replace(/\\/g,'\\\\').replace(/'/g,"\\'"));
  const nf=n=>(+n||0).toLocaleString('en-IN'), rs=n=>'₹'+fmtNum(+n||0);
  const up=s=>String(s||'').trim().toUpperCase(), nm=s=>up(s).replace(/[^A-Z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  const mob=v=>{ let d=String(v||'').replace(/\D/g,''); if(d.length>10) d=d.slice(-10); return /^[5-9]\d{9}$/.test(d)?d:''; };
  const panOk=p=>/^[A-Z]{5}\d{4}[A-Z]$/.test(up(p));
  const isAdm=()=>!!(CU && CU.role==='admin');
  const canUse=()=>!!CU && CU.role!=='mf_desk' && CU.role!=='backoffice';
  const pad=n=>String(n).padStart(2,'0');
  const dShift=(d,n)=>{ const x=new Date(d+'T12:00:00'); x.setDate(x.getDate()+n); return x.getFullYear()+'-'+pad(x.getMonth()+1)+'-'+pad(x.getDate()); };
  const dGap=(a,b)=>Math.round((new Date(b+'T12:00:00')-new Date(a+'T12:00:00'))/864e5);
  const col=()=>fdb.collection('crm_data');
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const ready=async()=>{ await window.waitForFdb(8000); if(!window.fdb) throw new Error('Could not connect to the server — please check the internet'); };

  // ── RM ka naam (PUJA MADAM → Puja) ─────────────────────────────────────
  let _rmAt=0,_rmC={};
  function rmOf(raw,seg){
    if(Date.now()-_rmAt>8000){ _rmC={}; _rmAt=Date.now(); }
    const k=seg+'|'+up(raw); if(_rmC[k]!==undefined) return _rmC[k];
    const R=up(raw), us=DB.get('users')||[];
    const u=!R?null:(us.find(x=>up(x.name)===R)||us.find(x=>((seg==='mf'?x.mf_dealers:x.eq_dealers)||[]).some(d=>up(d)===R)));
    return _rmC[k]=u?String(u.name).trim():(R?normRm(raw):'');
  }
  const staff=()=>(DB.get('users')||[]).filter(u=>!u.left_company && !['admin','mf_desk','backoffice'].includes(u.role));
  const mineEq=()=>new Set(getMyEqClients().map(c=>c.id)), mineMf=()=>new Set(getMyMfClients().map(c=>c.id));
  const eqVal=c=>{ const r=(typeof eqRiskFor==='function')&&eqRiskFor(c.code); return r?(+r.risk_val||0):(+c.asset_value||0); };

  // ── Chhote Firestore docs (60 sec cache) ───────────────────────────────
  const mem={};
  async function getDoc(k,dflt,force){
    if(!force && mem[k] && Date.now()-mem[k].at<60000) return mem[k].v;
    try{ await ready(); const d=await col().doc(k).get(); mem[k]={at:Date.now(), v:(d.exists&&d.data()&&d.data().data)||dflt}; }
    catch(e){ console.log('plus doc err',k,e); if(!mem[k]) return dflt; }
    return mem[k].v;
  }
  const doc=(k,dflt)=>mem[k]?mem[k].v:dflt;
  async function mergeDoc(k,data){ await ready(); await col().doc(k).set({data,updated:new Date().toISOString()},{merge:true}); delete mem[k]; }
  const DEL=()=>firebase.firestore.FieldValue.delete();
  // marks: 'S|Raju|2027-01-02'
  const markOf=k=>{ const v=doc('plus_marks',{})[k]; if(!v) return null; const p=String(v).split('|'); return {s:p[0],by:p[1],at:p[2]}; };
  async function mark(k,s){
    try{ await mergeDoc('plus_marks',{[k]: s?`${s}|${CU.name}|${today()}`:DEL()}); await getDoc('plus_marks',{},true); rerender(); }
    catch(e){ toast('Could not save: '+(e.message||e),'error'); }
  }

  // ══ Style + pages + menu ═════════════════════════════════════════════════
  const PAGES={
    'my-day':     {ic:'☀️', t:'My Day',          after:'nav-dashboard', r:renderDay},
    'family':     {ic:'👨‍👩‍👧', t:'Family Groups',   after:'nav-seminars',  r:renderFam},
    'cross-sell': {ic:'🎯', t:'Cross-sell',      after:'nav-family',    r:renderX},
    'sip-alerts': {ic:'🔔', t:'SIP Alerts',      after:'nav-mf-txns',   r:renderSip},
    'scorecard':  {ic:'🏅', t:'RM Scorecard',    after:'nav-reports',   r:renderScore}
  };
  function build(){
    if($('pl-style')) return;
    const s=document.createElement('style'); s.id='pl-style';
    s.textContent=`
    .pl-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
    .pl-bar select,.pl-bar input{padding:7px 10px;border:1px solid #cbd5e1;border-radius:9px;font-size:.82rem;background:#fff;min-width:130px}
    .pl-bar input[type=search]{min-width:210px}
    .pl-chips{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
    .pl-chip{border:1px solid #dbe2ec;background:#fff;border-radius:22px;padding:7px 15px;font-size:.82rem;font-weight:700;color:#475569;cursor:pointer}
    .pl-chip b{margin-left:5px;color:var(--navy)}
    .pl-chip.on{background:var(--navy);color:#fff;border-color:var(--navy)}.pl-chip.on b{color:var(--gold2)}
    .pl-wrap{background:#fff;border:1px solid var(--border);border-radius:12px;overflow:auto;margin-bottom:14px}
    .pl-t{width:100%;border-collapse:collapse;font-size:.82rem}
    .pl-t thead th{position:sticky;top:0;z-index:1;font-size:.76rem;padding:9px 11px;white-space:normal;line-height:1.25;text-transform:none;letter-spacing:0}
    .pl-t tbody td,.pl-t tfoot td{padding:8px 11px;white-space:normal;max-width:none;overflow:visible;text-transform:none;border-top:1px solid #eef2f7;vertical-align:middle}
    .pl-t .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
    .pl-t tfoot td{background:#eef2f7;font-weight:800;border-top:2px solid #cbd5e1}
    .pl-t tr.dim td{opacity:.5}
    .pl-nm{font-weight:700;color:var(--navy);cursor:pointer}.pl-nm:hover{text-decoration:underline}
    .pl-s{font-size:.74rem;color:#64748b}
    .pl-tag{display:inline-block;border-radius:20px;padding:2px 9px;font-size:.73rem;font-weight:700;margin:1px 4px 1px 0;white-space:nowrap}
    .pl-note{background:#eff6ff;border:1px solid #bfdbfe;color:#1e3a8a;border-radius:10px;padding:9px 13px;font-size:.82rem;margin-bottom:12px;line-height:1.5}
    .pl-note.am{background:#fffbeb;border-color:#fde68a;color:#92400e}.pl-note.rd{background:#fef2f2;border-color:#fecaca;color:#b91c1c}.pl-note.gr{background:#ecfdf5;border-color:#a7f3d0;color:#065f46}
    .pl-h{font-size:.92rem;font-weight:800;color:var(--navy);margin:16px 0 8px}
    .pl-h small{font-weight:500;color:#64748b;font-size:.78rem;margin-left:6px}
    .pl-b{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:4px 10px;font-size:.76rem;font-weight:700;color:#334155;cursor:pointer;white-space:nowrap;text-decoration:none;display:inline-block;margin:1px 2px}
    .pl-b:hover{background:#f1f5f9}
    .pl-empty{text-align:center;padding:36px;color:#64748b;font-size:.88rem}
    .pl-fam{background:#fff;border:1px solid var(--border);border-radius:12px;margin-bottom:9px;overflow:hidden}
    .pl-fam>summary{display:flex;gap:10px 18px;flex-wrap:wrap;align-items:center;padding:12px 15px;cursor:pointer;list-style:none}
    .pl-fam>summary::-webkit-details-marker{display:none}
    .pl-fam[open]>summary{background:#f8fafc;border-bottom:1px solid var(--border)}
    .pl-fam .ttl{font-weight:800;color:var(--navy);flex:1 1 230px}
    .pl-fam .v{text-align:right;min-width:125px;white-space:nowrap}.pl-fam .v b{display:block;font-size:.95rem;color:var(--navy)}
    #plBanner,[id^="pl-"],#plFamBox .pl-wrap,#plPop .modal-body{text-transform:none}
    #pl-scorecard .pl-sc thead th{position:static}
    body.no-cx .pl-adm{display:none!important}
    /* 🎨 Line wala saaf look (2-Jan-2027, Dilip): ek client / RM = ek line, halka watercolor rang. --a = rang (r,g,b), --t = gehra text */
    .pl-chips{flex-wrap:nowrap;overflow-x:auto;padding-bottom:3px}
    .pl-chip{flex:none;background:rgba(var(--a),.13);border-color:rgba(var(--a),.35);color:#475569;font-weight:600}.pl-chip b{color:var(--t)}
    .pl-chip.on{background:rgba(var(--a),.32);border-color:var(--t);color:var(--navy)}.pl-chip.on b{color:var(--t)}
    .pl-t tbody tr.w td{background:transparent;padding-top:10px;padding-bottom:10px;white-space:nowrap}
    .pl-t tbody tr.w{background:linear-gradient(90deg,rgba(var(--a),.24),rgba(var(--a),.07) 38%,rgba(var(--a),.02) 75%),#fff}
    .pl-t tbody tr.w td:first-child{box-shadow:inset 3px 0 0 rgba(var(--a),.85)}
    .pl-t tbody tr.w:hover{background:rgba(var(--a),.2)}
    .pl-t .cut{max-width:230px;overflow:hidden;text-overflow:ellipsis}
    .pl-ph{color:var(--navy);text-decoration:none;font-variant-numeric:tabular-nums}.pl-ph:hover{text-decoration:underline}
    .pl-i{border:0;background:none;cursor:pointer;font-size:.95rem;padding:3px 6px;border-radius:7px;text-decoration:none}.pl-i:hover{background:rgba(15,31,61,.08)}
    .pl-fam{background:linear-gradient(90deg,rgba(var(--a),.24),rgba(var(--a),.07) 38%,rgba(var(--a),.02) 75%),#fff;box-shadow:inset 3px 0 0 rgba(var(--a),.85);margin-bottom:6px}.pl-fam>summary{padding:9px 15px;flex-wrap:nowrap}.pl-fam[open]>summary{background:transparent}.pl-fam .ttl{flex:1 1 auto;min-width:0}
    @media(max-width:768px){.pl-fam>summary{flex-wrap:wrap}}
    @media(max-width:768px){.pl-t{font-size:.78rem}.pl-fam .v{min-width:70px}.pl-bar select,.pl-bar input{min-width:0;flex:1 1 44%}}`;
    document.head.appendChild(s);
    const box=$('page-dashboard').parentNode;
    const b=document.createElement('div'); b.id='plBanner'; box.insertBefore(b,box.firstChild);
    Object.entries(PAGES).forEach(([id,p])=>{
      const d=document.createElement('div'); d.className='page'; d.id='page-'+id;
      d.innerHTML=`<div class="page-hdr"><div class="page-title">${p.ic} ${p.t} <span id="pl-${id}-n"></span></div></div><div id="pl-${id}"></div>`;
      box.appendChild(d);
      const n=document.createElement('div'); n.className='nav-item'; n.id='nav-'+id; n.style.display='none'; n.onclick=()=>showPage(id);
      n.innerHTML=`<span class="icon">${p.ic}</span> ${p.t} <span class="nav-badge" id="nb-${id}" style="display:none">0</span>`;
      const a=$(p.after); if(a) a.after(n);
    });
    // 💾 Backup page ka hissa
    const bp=$('page-rm-backup'); if(bp){ const d=document.createElement('div'); d.id='pl-bk'; d.style.cssText='max-width:980px;margin-top:16px'; bp.appendChild(d); }
    // 🔄 Buddy card — Users & Settings
    const ul=$('user-list'); if(ul){ const d=document.createElement('div'); d.id='pl-buddy'; ul.after(d); }
  }
  let _hooked=false;
  function hook(){
    if(_hooked || typeof window.showPage!=='function') return; _hooked=true;
    const sp=window.showPage;
    window.showPage=function(id){
      if(PAGES[id] && !canUse()) return;
      const r=sp.apply(this,arguments);
      if(PAGES[id]) open(id); else if(id==='rm-backup') renderBk(true); else if(id==='admin') renderBuddy();
      return r;
    };
    if(typeof window.viewClient==='function'){
      const vc=window.viewClient;
      window.viewClient=function(id,seg){
        const r=vc.apply(this,arguments);
        try{ if(canUse()) famBox(id,seg); }catch(e){ console.log('fam box err',e); }
        return r;
      };
    }
  }
  const curPage=()=>getCurrentPageId();
  async function open(id){
    const box=$('pl-'+id); if(!box.innerHTML) box.innerHTML='<div class="pl-empty">⏳ Loading…</div>';
    await Promise.all([getDoc('plus_marks',{}),getDoc('family_groups',{}),getDoc('sip_closed',[])]);
    if(curPage()===id) PAGES[id].r();
  }
  function rerender(){ const id=curPage(); if(PAGES[id] && id!=='scorecard') PAGES[id].r(); badges(); }
  const cnt=(id,t)=>{ const e=$('pl-'+id+'-n'); if(e) e.textContent=t; };
  // list ka chhota tukda + "Show all"
  const lim={};
  const more=(id,total,shown)=>total>shown?`<div style="text-align:center;padding:10px"><button class="pl-b" onclick="PLUS._all('${id}')">Show all ${nf(total)}</button></div>`:'';
  const cap=(id,L,n)=>lim[id]?L:L.slice(0,n);
  const rmSel=(id,val,fn)=>isAdm()?`<select id="${id}" onchange="${fn}"><option value="">👥 All RMs</option>${[...new Set(staff().map(u=>u.name.trim()))].sort().map(n=>`<option ${n===val?'selected':''}>${esc(n)}</option>`).join('')}</select>`:'';
  const contact=(m)=>mob(m)?`<a class="pl-ph" href="tel:${mob(m)}">${mob(m)}</a> <a class="pl-i" href="https://wa.me/91${mob(m)}" target="_blank" rel="noopener" title="WhatsApp">💬</a>`:'<span class="pl-s">No mobile</span>';
  const editB=(id,seg)=>`<button class="pl-b" onclick="editClient('${js(id)}','${seg}')">✏️ Log call</button>`;

  const WC={blue:['96,165,250','#1e40af'],mint:['52,211,153','#047857'],peach:['251,146,60','#b45309'],lav:['167,139,250','#5b21b6'],rose:['244,114,182','#9d174d'],aqua:['34,211,238','#0e7490'],lemon:['250,204,21','#854d0e'],red:['248,113,113','#b91c1c'],slate:['148,163,184','#334155']};
  const WK=['blue','mint','lav','peach','aqua','rose','lemon'], wc=k=>{ const c=WC[k]||WC.blue; return `--a:${c[0]};--t:${c[1]}`; };
  const colRm=n=>{ const L=staff().map(u=>u.name.trim()).sort(), i=L.indexOf(n); return WK[(i<0?0:i)%WK.length]; };
  const colOf=t=>{ let h=0; for(const ch of String(t)) h=(h*31+ch.charCodeAt(0))>>>0; return WK[h%WK.length]; };

  // ══ 👤 Log (person): Equity + MF record jo ek hi insaan ke hain ══════════
  let _pAt=0,_p=null,_pSig='';
  function people(){
    const E=DB.get('eq_clients')||[], M=DB.get('mf_clients')||[], sg=E.length+'|'+M.length;
    if(_p && _pSig===sg && Date.now()-_pAt<15000 && _p.E===E && _p.M===M) return _p;
    const by={}, ref={}, mn={}, L=[];
    const mk=(k)=>{ if(!by[k]){ by[k]={k,eq:[],mf:[],mobs:new Set(),mails:new Set()}; L.push(by[k]); } return by[k]; };
    const put=(p,seg,c)=>{ p[seg==='equity'?'eq':'mf'].push(c); ref[seg+'|'+c.id]=p; if(!p.name||(seg==='mf'&&!p.nmf)){ p.name=String(c.name||'').trim(); p.nmf=seg==='mf'; }
      [c.mobile,c.alt_mobile].forEach(m=>{ m=mob(m); if(m){ p.mobs.add(m); mn[m+'|'+nm(c.name)]=mn[m+'|'+nm(c.name)]||p; } });
      const em=up(c.email); if(/^[^@\s]+@[^@\s]+\.[A-Z]+$/.test(em)) p.mails.add(em); if(c.is_minor) p.minor=true; };
    const rest=[];
    const go=(seg,c)=>{ if(!c||!c.id) return; if(panOk(c.pan) && !(seg==='mf'&&c.is_minor)) put(mk('P:'+up(c.pan)),seg,c); else rest.push([seg,c]); };
    M.forEach(c=>go('mf',c)); E.forEach(c=>go('equity',c));
    rest.forEach(([seg,c])=>{                       // PAN nahi: same mobile + same naam = wahi insaan
      const m=mob(c.mobile), k=m+'|'+nm(c.name), x=!c.is_minor && m && mn[k];
      put(x||mk(seg+'|'+c.id),seg,c);
    });
    L.forEach(p=>{
      p.aum=p.mf.reduce((s,c)=>s+(+c.aum||0),0); p.sip=p.mf.reduce((s,c)=>s+(+c.sip_amount||0),0);
      p.ast=p.eq.reduce((s,c)=>s+eqVal(c),0); p.ref=p.mf[0]?'mf|'+p.mf[0].id:'equity|'+p.eq[0].id;
      const c=p.mf.find(x=>mob(x.mobile))||p.eq.find(x=>mob(x.mobile)); p.mobile=c?mob(c.mobile):[...p.mobs][0]||'';
    });
    _pAt=Date.now(); _pSig=sg; _p={L,ref,by,E,M}; return _p;
  }
  // Is insaan ke mere (RM ke) record
  function own(p,Se,Sm){ return {eq:p.eq.filter(c=>Se.has(c.id)), mf:p.mf.filter(c=>Sm.has(c.id))}; }
  const rmsOf=p=>[...new Set(p.eq.map(c=>rmOf(c.rm,'eq')).concat(p.mf.map(c=>rmOf(c.rm,'mf'))).filter(Boolean))];
  const openP=p=>p.mf[0]?[p.mf[0].id,'mf']:[p.eq[0].id,'equity'];

  // ══ 4. 👨‍👩‍👧 FAMILY ═══════════════════════════════════════════════════════
  const OFFICE=['9204795300'];                     // staff ke phone family nahi banate
  let _fm=null;
  function families(){
    const P=people(), F=doc('family_groups',{}), logs=DB.get('call_logs')||[];
    if(_fm && _fm.P===P && _fm.F===F && _fm.logs===logs) return _fm;
    const par=new Map(), why=new Map(), find=x=>{ while(par.get(x)!==x){ par.set(x,par.get(par.get(x))); x=par.get(x); } return x; };
    P.L.forEach(p=>par.set(p,p));
    const say=(p,t)=>{ if(!why.has(p)) why.set(p,new Set()); why.get(p).add(t); };
    const uni=(a,b,t)=>{ if(!a||!b||a===b) return; par.set(find(a),find(b)); say(a,t); say(b,t); };
    const cut=new Set(Object.keys(F.cut||{}).map(r=>P.ref[r]).filter(Boolean));
    const off=new Set(OFFICE.concat((DB.get('users')||[]).map(u=>mob(u.mobile||u.phone)).filter(Boolean)));
    const idx=(f,max,t)=>{ const m={}; P.L.forEach(p=>{ if(!cut.has(p)) p[f].forEach(v=>(m[v]=m[v]||[]).push(p)); });
      Object.keys(m).forEach(v=>{ if(off.has(v)) return; const a=m[v]; if(a.length<2||a.length>max) return; a.slice(1).forEach(x=>uni(a[0],x,t)); }); };
    idx('mobs',8,'Same mobile'); idx('mails',6,'Same email');
    P.L.forEach(p=>{ if(p.minor && !cut.has(p)) p.mf.forEach(c=>{ const g=panOk(c.pan)&&P.by['P:'+up(c.pan)]; if(g && !cut.has(g)) uni(p,g,'Minor — guardian PAN'); }); });
    logs.forEach(l=>{ if(l && l.fam_id){ const a=P.ref[(l.seg==='mf'?'mf|':'equity|')+l.client_id], b=P.ref['equity|'+l.fam_id]; if(a&&b&&!cut.has(a)&&!cut.has(b)) uni(a,b,'Call log'); } });
    Object.values(F.add||{}).forEach(x=>{ if(x) uni(P.ref[x.a],P.ref[x.b],'Added by '+(x.by||'RM')); });
    const g=new Map(); P.L.forEach(p=>{ const r=find(p); if(!g.has(r)) g.set(r,[]); g.get(r).push(p); });
    const of=new Map(), L=[]; const names=F.names||{}, nameBy=new Map(); Object.keys(names).forEach(r=>{ const p=P.ref[r]; if(p&&names[r]) nameBy.set(p,names[r]); });
    g.forEach(ms=>{ if(ms.length<2) return;
      ms.sort((a,b)=>(!!a.minor-!!b.minor)||((b.aum+b.ast)-(a.aum+a.ast)));
      const f={ms, aum:0, sip:0, ast:0, name:(ms.map(p=>nameBy.get(p)).find(Boolean))||ms[0].name+' family', id:ms.map(p=>p.ref).sort()[0]};
      ms.forEach(p=>{ f.aum+=p.aum; f.sip+=p.sip; f.ast+=p.ast; of.set(p,f); }); L.push(f); });
    return _fm={P,F,logs,L,of,why};
  }
  let fq='', fRm='';
  function famRows(f,Se,Sm,act){
    const fm=families(), adm=isAdm();
    return f.ms.map(p=>{
      const o=own(p,Se,Sm), mine=adm||o.eq.length||o.mf.length, [id,seg]=openP(mine&&!adm?{mf:o.mf,eq:o.eq}:p);
      return `<tr><td>${mine?`<span class="pl-nm" onclick="viewClient('${js(id)}','${seg}')">${esc(p.name)}</span>`:`<b>${esc(p.name)}</b>`}${p.minor?' <span class="pl-tag" style="background:#fce7f3;color:#9d174d">Minor</span>':''}
        <div class="pl-s">${[...(fm.why.get(p)||[])].map(esc).join(' · ')}</div></td>
        <td>${esc(rmsOf(p).join(', ')||'—')}</td>
        <td>${mine?contact(p.mobile):'<span class="pl-s">With another RM</span>'}</td>
        <td class="n">${mine?(p.mf.length?rs(p.aum):'—'):'—'}</td><td class="n">${mine?(p.sip?rs(p.sip):'—'):'—'}</td><td class="n">${mine?(p.eq.length?rs(p.ast):'—'):'—'}</td>
        ${act?`<td>${mine?`<button class="pl-b" title="Take this person out of the family" onclick="PLUS._famCut('${js(p.ref)}')">✕ Remove</button>`:''}</td>`:''}</tr>`; }).join('');
  }
  const famHead=act=>`<thead><tr><th>Member</th><th>RM</th><th>Contact</th><th class="n">MF AUM</th><th class="n">Monthly SIP</th><th class="n">Equity asset</th>${act?'<th></th>':''}</tr></thead>`;
  function famTot(f,Se,Sm){ if(isAdm()) return f; const t={aum:0,sip:0,ast:0,part:false}; f.ms.forEach(p=>{ const o=own(p,Se,Sm); if(o.eq.length||o.mf.length){ t.aum+=p.aum; t.sip+=p.sip; t.ast+=p.ast; } else t.part=true; }); return t; }
  function famList(){
    const Se=mineEq(), Sm=mineMf(), adm=isAdm(), q=up(fq);
    return families().L.filter(f=>adm||f.ms.some(p=>{ const o=own(p,Se,Sm); return o.eq.length||o.mf.length; }))
      .filter(f=>!fRm||f.ms.some(p=>rmsOf(p).includes(fRm)))
      .filter(f=>!q||up(f.name).includes(q)||f.ms.some(p=>up(p.name).includes(q)||[...p.mobs].some(m=>m.includes(q))||p.eq.some(c=>up(c.code)===q)))
      .map(f=>({f,t:famTot(f,Se,Sm)})).sort((a,b)=>(b.t.aum+b.t.ast)-(a.t.aum+a.t.ast));
  }
  let fOpen=new Set();
  function renderFam(){
    const box=$('pl-family'), L=famList(), Se=mineEq(), Sm=mineMf();
    cnt('family',nf(L.length)+' families');
    const shown=cap('family',L,60);
    const foc=document.activeElement&&document.activeElement.id==='pl-fq';
    box.innerHTML=`<div class="pl-note">People are grouped when they share a <b>mobile</b>, an <b>email</b>, or a <b>guardian’s PAN</b> (minors), or when an RM logged “Spoke to a family member”. Wrong person in a group? Press <b>✕ Remove</b>. Someone missing? Press <b>＋ Add member</b>.</div>
      <div class="pl-bar"><input type="search" id="pl-fq" data-no-uppercase="1" placeholder="Search name, mobile or code" value="${esc(fq)}" oninput="PLUS._fq(this.value)">${rmSel('pl-frm',fRm,'PLUS._frm(this.value)')}
      ${isAdm()?'<button class="btn btn-outline" onclick="PLUS._famX()">⬇️ Excel</button>':''}</div>
      ${shown.length?shown.map(({f,t})=>`<details class="pl-fam" style="${wc(colOf(f.id))}" ${fOpen.has(f.id)?'open':''} ontoggle="PLUS._fo('${js(f.id)}',this.open)"><summary><span class="ttl">👨‍👩‍👧 ${esc(f.name)}<span class="pl-s" style="font-weight:500;margin-left:8px">${f.ms.length} members${f.ms.length>10?' · ⚠️ large group, please check':''}${t.part?' · totals: your clients only':''}</span></span>
        <span class="v"><span class="pl-s">MF AUM </span><b style="display:inline">${rs(t.aum)}</b></span><span class="v"><span class="pl-s">SIP </span><b style="display:inline">${rs(t.sip)}</b></span><span class="v"><span class="pl-s">Equity </span><b style="display:inline">${rs(t.ast)}</b></span></summary>
        ${fOpen.has(f.id)?famBody(f,Se,Sm):''}</details>`).join('')+more('family',L.length,shown.length):'<div class="pl-empty">No family found</div>'}`;
    if(foc){ const i=$('pl-fq'); i.focus(); i.setSelectionRange(i.value.length,i.value.length); }
  }
  const famBody=(f,Se,Sm)=>`<div style="overflow:auto"><table class="pl-t">${famHead(1)}<tbody>${famRows(f,Se,Sm,1)}</tbody></table></div><div style="padding:10px 12px"><button class="pl-b" onclick="PLUS._famAdd('${js(f.ms[0].ref)}')">＋ Add member</button><button class="pl-b" onclick="PLUS._famName('${js(f.ms[0].ref)}')">✏️ Rename</button></div>`;
  async function famBox(id,seg){                    // client popup me family
    await getDoc('family_groups',{});
    const body=$('viewModalBody'); if(!body || !$('viewModal').classList.contains('open')) return;
    const p=people().ref[(seg==='mf'?'mf|':'equity|')+id]; if(!p) return;
    const old=$('plFamBox'); if(old) old.remove();
    const f=families().of.get(p), Se=mineEq(), Sm=mineMf(), d=document.createElement('div'); d.id='plFamBox'; d.style.marginTop='12px';
    const t=f&&famTot(f,Se,Sm);
    d.innerHTML=`<div class="form-section">👨‍👩‍👧 Family${f?` (${f.ms.length}) <span style="font-weight:600;color:var(--gray);text-transform:none;letter-spacing:0">· MF AUM ${rs(t.aum)} · SIP ${rs(t.sip)} · Equity ${rs(t.ast)}${t.part?' (your clients only)':''}</span>`:''}</div>
      ${f?`<div class="pl-wrap"><table class="pl-t">${famHead(0)}<tbody>${famRows(f,Se,Sm,0)}</tbody></table></div>`:'<p class="pl-s">No family member linked yet.</p>'}
      <button class="pl-b" onclick="PLUS._famAdd('${js(p.ref)}')">＋ Add family member</button>`;
    body.appendChild(d);
  }
  // ＋ Add member popup
  function popup(title,html,foot){
    let d=$('plPop'); if(!d){ d=document.createElement('div'); d.id='plPop'; d.className='modal-overlay'; d.style.zIndex='100001'; d.onclick=e=>{ if(e.target===d) closeModal('plPop'); }; document.body.appendChild(d); }
    d.innerHTML=`<div class="modal" style="width:min(560px,96vw)"><div class="modal-hdr"><h3>${title}</h3><button class="modal-close" onclick="closeModal('plPop')">×</button></div><div class="modal-body">${html}</div>${foot?`<div class="modal-footer">${foot}</div>`:''}</div>`;
    d.classList.add('open');
  }
  let addRef='';
  function famAdd(ref){ addRef=ref; const p=people().ref[ref]; if(!p) return;
    popup('＋ Add family member',`<p class="pl-s" style="margin-bottom:8px">Family of <b>${esc(p.name)}</b> — type the name, mobile or client code</p><input id="pl-aq" type="search" data-no-uppercase="1" style="width:100%;padding:10px;border:1.5px solid #cbd5e1;border-radius:9px" oninput="PLUS._aq(this.value)"><div id="pl-ar" style="margin-top:10px;max-height:46vh;overflow:auto"></div>`);
    setTimeout(()=>$('pl-aq')&&$('pl-aq').focus(),60); }
  function aq(v){
    const q=up(v), out=$('pl-ar'); if(q.length<3){ out.innerHTML='<p class="pl-s">Type at least 3 letters</p>'; return; }
    const Se=mineEq(), Sm=mineMf(), adm=isAdm(), me=people().ref[addRef];
    const L=people().L.filter(p=>p!==me && (up(p.name).includes(q)||[...p.mobs].some(m=>m.includes(q))||p.eq.some(c=>up(c.code)===q))).filter(p=>{ if(adm) return true; const o=own(p,Se,Sm); return o.eq.length||o.mf.length; }).slice(0,25);
    out.innerHTML=L.length?L.map(p=>`<button class="pl-b" style="display:block;width:100%;text-align:left;padding:9px 12px;margin:4px 0" onclick="PLUS._famDo('${js(p.ref)}')">${esc(p.name)} <span class="pl-s">${esc(p.mobile)} · ${esc(rmsOf(p).join(', '))}</span></button>`).join(''):'<p class="pl-s">No client found</p>';
  }
  async function famSave(data,msg){
    try{ await mergeDoc('family_groups',data); await getDoc('family_groups',{},true); toast(msg,'success'); if(curPage()==='family') renderFam(); }
    catch(e){ toast('Could not save: '+(e.message||e),'error'); } }
  async function famDo(ref){
    const P=people(), F=doc('family_groups',{}), cut={};      // pehle hataya tha to ab wapas
    [ref,addRef].forEach(r=>{ const p=P.ref[r]; Object.keys(F.cut||{}).forEach(k=>{ if(P.ref[k]===p) cut[k]=DEL(); }); });
    closeModal('plPop');
    await famSave({add:{[uid()]:{a:addRef,b:ref,by:CU.name,at:today()}}, ...(Object.keys(cut).length?{cut}:{})},'✅ Added to the family');
    const vm=$('viewModal'), [s,id]=addRef.split('|'); if(vm && vm.classList.contains('open')) famBox(id,s);
  }
  async function famCut(ref){
    const P=people(), p=P.ref[ref]; if(!p || !confirm(`Remove ${p.name} from this family?`)) return;
    const add={}; Object.entries(doc('family_groups',{}).add||{}).forEach(([k,x])=>{ if(x && (P.ref[x.a]===p||P.ref[x.b]===p)) add[k]=DEL(); });
    await famSave({cut:{[ref]:{by:CU.name,at:today()}}, ...(Object.keys(add).length?{add}:{})},'Removed from the family');
  }
  async function famName(ref){ const f=families().of.get(people().ref[ref]); if(!f) return; const n=prompt('Family name:',f.name); if(n===null) return;
    const names={}; f.ms.forEach(p=>{ names[p.ref]=DEL(); }); if(n.trim()) names[ref]=n.trim().slice(0,60); await famSave({names},'✅ Saved'); }
  function famX(){ const L=famList(), all=isAdm(); if(!all) return; const rows=[]; L.forEach(({f})=>f.ms.forEach(p=>rows.push([f.name,p.name,p.mobile,rmsOf(p).join(', '),Math.round(p.aum),Math.round(p.sip),Math.round(p.ast)])));
    dnXlsx('Family_Groups_'+today()+'.xlsx','Family Groups',[{header:'Family',width:30},{header:'Member',width:28},{header:'Mobile',width:13},{header:'RM',width:16},{header:'MF AUM',width:14},{header:'Monthly SIP',width:12},{header:'Equity Asset',width:14}],rows); }

  // ══ 3. 🎯 CROSS-SELL ═════════════════════════════════════════════════════
  const XS={mf:['🏦','No Mutual Fund'], sip:['🔁','No SIP'], eq:['📈','No Equity / Demat'], health:['🏥','No Health Insurance'], life:['🛡️','No Life Insurance']};
  const XC={mf:'blue',sip:'mint',eq:'lav',health:'rose',life:'peach'};
  let xTab='mf', xRm='', xMin=0, xq='';
  function opIdx(){
    const m={health:new Set(),life:new Set()};
    ((typeof getOpEntries==='function')?getOpEntries():[]).forEach(e=>{ const t=e.product_type; if(!m[t]) return; if(panOk(e.pan)) m[t].add('P:'+up(e.pan)); const b=mob(e.mobile||e.client_mobile); if(b) m[t].add(b+'|'+nm(e.client_name||e.name)); if(e.client_id) m[t].add('I:'+e.client_id); });
    return m;
  }
  function xAll(){
    const P=people(), Se=mineEq(), Sm=mineMf(), op=opIdx(), mfMob=new Set(); P.M.forEach(c=>{ const m=mob(c.mobile); if(m) mfMob.add(m); });
    const lim6=dShift(today(),-180), out=[];
    P.L.forEach(p=>{
      const o=own(p,Se,Sm), eq=o.eq.filter(c=>c.status!=='Closed'), all=eq.concat(o.mf);
      if(!all.length || all.some(c=>c.do_not_call) || p.minor) return;
      if(!p.mf.length && p.eq.every(c=>c.status==='Closed')) return;
      const hasP=t=>op[t].has('P:'+(p.k.startsWith('P:')?p.k.slice(2):'?'))||[...p.mobs].some(m=>op[t].has(m+'|'+nm(p.name)))||all.some(c=>op[t].has('I:'+c.id));
      const noPan=!p.k.startsWith('P:');
      const has={eq:p.eq.some(c=>c.status!=='Closed'), mf:p.mf.some(c=>c.status!=='Prospect'||+c.aum>0)||(noPan&&[...p.mobs].some(m=>mfMob.has(m))), sip:p.sip>0||p.mf.some(c=>+c.sip_count>0), health:hasP('health'), life:hasP('life')};
      const gaps=['mf','eq','health','life'].filter(t=>!has[t]); if(has.mf && !has.sip) gaps.push('sip');
      const ni=new Set(Object.keys(XS).filter(t=>{ const m=markOf('xs:'+p.ref+':'+t); return m && m.s==='NI' && m.at>=lim6; }));
      const seg=o.mf[0]?'mf':'equity', c=o.mf[0]||eq[0];
      out.push({p,has,gaps,ni,val:p.aum+p.ast,rm:rmOf(c.rm,seg==='mf'?'mf':'eq'),c,seg,last:all.map(x=>String(x.last_call_date||'').slice(0,10)).sort().pop()||''});
    });
    return out;
  }
  const xFor=(A,t)=>A.filter(x=>x.gaps.includes(t)&&!x.ni.has(t)&&x.val>=xMin);
  function renderX(){
    const box=$('pl-cross-sell'), q=up(xq), A=xAll().filter(x=>(!xRm||rmsOf(x.p).includes(xRm))&&(!q||up(x.p.name).includes(q)||[...x.p.mobs].some(m=>m.includes(q))));
    const L=xFor(A,xTab).sort((a,b)=>b.val-a.val), shown=cap('cross-sell',L,100), foc=document.activeElement&&document.activeElement.id==='pl-xq';
    cnt('cross-sell',nf(L.length)+' clients');
    box.innerHTML=`<div class="pl-chips">${Object.entries(XS).map(([k,v])=>`<button class="pl-chip ${k===xTab?'on':''}" style="${wc(XC[k])}" onclick="PLUS._xt('${k}')">${v[0]} ${v[1]}<b>${nf(xFor(A,k).length)}</b></button>`).join('')}</div>
      <div class="pl-bar"><input type="search" id="pl-xq" data-no-uppercase="1" placeholder="Search name or mobile" value="${esc(xq)}" oninput="PLUS._xq(this.value)">${rmSel('pl-xrm',xRm,'PLUS._xrm(this.value)')}
        <select onchange="PLUS._xm(this.value)">${[[0,'Any value'],[1e5,'₹1 lakh and above'],[5e5,'₹5 lakh and above'],[1e6,'₹10 lakh and above'],[25e5,'₹25 lakh and above']].map(([v,t])=>`<option value="${v}" ${v==xMin?'selected':''}>${t}</option>`).join('')}</select>
        ${isAdm()?'<button class="btn btn-outline" onclick="PLUS._xx()">⬇️ Excel</button>':''}</div>
      ${xTab==='health'||xTab==='life'?'<div class="pl-note am">Insurance is checked only against the CRM’s <b>Other Products</b> page. A client may already have a policy from somewhere else.</div>':''}
      <div class="pl-wrap" style="max-height:66vh"><table class="pl-t"><thead><tr><th>Client</th><th>RM</th><th>Contact</th><th class="n">Equity asset</th><th class="n">MF AUM</th><th class="n">Monthly SIP</th><th>Has with us</th><th>Last call</th><th></th></tr></thead><tbody>
      ${shown.map(x=>`<tr class="w" style="${wc(XC[xTab])}"><td><span class="pl-nm" onclick="viewClient('${js(x.c.id)}','${x.seg}')">${esc(x.p.name)}</span></td><td>${esc(x.rm||'—')}</td><td>${contact(x.p.mobile)}</td>
        <td class="n">${x.p.ast?rs(x.p.ast):'—'}</td><td class="n">${x.p.aum?rs(x.p.aum):'—'}</td><td class="n">${x.p.sip?rs(x.p.sip):'—'}</td>
        <td>${[['eq','Equity'],['mf','MF'],['sip','SIP'],['health','Health'],['life','Life']].filter(([k])=>x.has[k]).map(z=>z[1]).join(', ')||'—'}</td>
        <td style="white-space:nowrap">${x.last?fmtDate(x.last):'<span class="pl-s">Never</span>'}</td>
        <td style="white-space:nowrap">${editB(x.c.id,x.seg)}<button class="pl-b" title="Not interested — hide from this list for 6 months" onclick="PLUS._mark('xs:${js(x.p.ref)}:${xTab}','NI')">Not interested</button></td></tr>`).join('')||'<tr><td colspan="9" class="pl-empty">No clients here 👍</td></tr>'}
      </tbody></table>${more('cross-sell',L.length,shown.length)}</div>`;
    if(foc){ const i=$('pl-xq'); i.focus(); i.setSelectionRange(i.value.length,i.value.length); }
  }
  function xx(){ if(!isAdm()) return; const A=xAll().filter(x=>!xRm||rmsOf(x.p).includes(xRm)), L=xFor(A,xTab).sort((a,b)=>b.val-a.val), y=v=>v?'Yes':'No';
    dnXlsx('Cross_Sell_'+xTab+'_'+today()+'.xlsx','Cross-sell — '+XS[xTab][1],[{header:'Client',width:30},{header:'Mobile',width:13},{header:'RM',width:13},{header:'Equity Asset',width:14},{header:'MF AUM',width:14},{header:'Monthly SIP',width:12},{header:'Equity',width:9},{header:'MF',width:9},{header:'SIP',width:9},{header:'Health',width:9},{header:'Life',width:9},{header:'Last Call',width:13}],
      L.map(x=>[x.p.name,x.p.mobile,x.rm,Math.round(x.p.ast),Math.round(x.p.aum),Math.round(x.p.sip),y(x.has.eq),y(x.has.mf),y(x.has.sip),y(x.has.health),y(x.has.life),fmtDate(x.last)])); }

  // ══ 2. 🔔 SIP ALERTS ════════════════════════════════════════════════════
  const NOEND='2090';
  const sipKey=x=>'sip:'+(x.trxn||[x.cid,x.folio,x.scheme].join('~')).replace(/[.\/\[\]*`]/g,'_');
  function sipEnding(days){
    const t=today(), lim=dShift(t,days), out=[]; let have=0, tot=0;
    getMyMfClients().forEach(c=>(Array.isArray(c.sip_details)?c.sip_details:[]).forEach(d=>{ tot++; if(!d.end) return; have++; if(d.end<NOEND && d.end>=t && d.end<=lim) out.push({...d,cid:c.id,name:c.name,mobile:c.mobile,rm:rmOf(c.rm,'mf'),left:dGap(t,d.end)}); }));
    return {L:out.sort((a,b)=>a.end.localeCompare(b.end)), have, tot};
  }
  function sipStopped(){ const S=mineMf(), M={}; (DB.get('mf_clients')||[]).forEach(c=>M[c.id]=c);
    return (doc('sip_closed',[])||[]).filter(x=>x && S.has(x.cid)).map(x=>{ const c=M[x.cid]||{}; return {...x,name:c.name||x.name,mobile:c.mobile,rm:rmOf(c.rm||x.rm,'mf'),doneEnd:!!x.end&&x.end<=dShift(x.on,7)}; }).sort((a,b)=>b.on.localeCompare(a.on)||b.amount-a.amount); }
  // app-1 ka SIP import yahan batata hai ki kaunsi SIP nayi file me nahi mili
  async function sipClosed(list,oldTot){
    if(!Array.isArray(list)||!list.length) return;
    if(oldTot>=20 && list.length>oldTot*0.3){ setTimeout(()=>popup('⚠️ Please check the SIP file',`<p style="font-size:.92rem;line-height:1.6"><b>${nf(list.length)} of ${nf(oldTot)}</b> SIPs are missing from this file, so it may be incomplete. The CRM now shows only the SIPs in this file. If the file was not complete, please import the full Running SIP Report again.</p><p class="pl-s" style="margin-top:8px">The “Stopped SIPs” list was not changed.</p>`,`<button class="btn btn-primary" onclick="closeModal('plPop')">OK</button>`),1500); return; }   // success toast ise dhak na de
    const on=today(), lim=dShift(on,-365);
    try{ await ready(); const r=col().doc('sip_closed');
      await fdb.runTransaction(async tx=>{ const d=await tx.get(r), cur=(d.exists&&d.data()&&Array.isArray(d.data().data))?d.data().data:[], by={};
        cur.concat(list.map(x=>({...x,on}))).forEach(x=>{ if(x.on>=lim) by[(x.trxn||x.cid+x.scheme)+'|'+x.on]=x; });
        tx.set(r,{data:DB._clean(Object.values(by)),updated:new Date().toISOString()}); });
      delete mem.sip_closed; await getDoc('sip_closed',[],true); badges();
      toast(`🔔 ${list.length} SIP(s) stopped since the last report — see MF → SIP Alerts`,'info');
    }catch(e){ console.log('sip closed save err',e); toast('Could not save the stopped SIP list: '+(e.message||e),'error'); }
  }
  let sTab='end', sDays=90, sRm='', sHid=false;
  function renderSip(){
    const box=$('pl-sip-alerts'), f=L=>L.filter(x=>!sRm||x.rm===sRm), E=sipEnding(sDays), en=f(E.L), st=f(sipStopped());
    const open_=L=>L.filter(x=>!markOf(sipKey(x))), isE=sTab==='end', src=isE?en:st, L=sHid?src:open_(src);
    cnt('sip-alerts',nf(L.length)+' SIPs · ₹'+nf(Math.round(L.reduce((t,x)=>t+(+x.amount||0),0)))+' per month');
    const note=!E.tot?'<div class="pl-note am">No SIP details in the CRM yet. Please import the <b>Running SIP Report</b> (MF Investors → Import).</div>':!E.have?'<div class="pl-note am">SIP end dates are not in the CRM yet. Please import the <b>Running SIP Report</b> once (MF Investors → Import). After that the dates fill in by themselves with every import.</div>':'';
    const shown=cap('sip-alerts',L,150);
    box.innerHTML=`${note}<div class="pl-chips"><button class="pl-chip ${isE?'on':''}" style="${wc('peach')}" onclick="PLUS._st('end')">⏳ Ending soon<b>${nf(open_(en).length)}</b></button><button class="pl-chip ${!isE?'on':''}" style="${wc('red')}" onclick="PLUS._st('stop')">🛑 Stopped SIPs<b>${nf(open_(st).length)}</b></button></div>
      <div class="pl-bar">${isE?`<select onchange="PLUS._sd(this.value)">${[[30,'Next 30 days'],[60,'Next 60 days'],[90,'Next 90 days'],[365,'Next 1 year']].map(([v,t])=>`<option value="${v}" ${v==sDays?'selected':''}>${t}</option>`).join('')}</select>`:''}${rmSel('pl-srm',sRm,'PLUS._srm(this.value)')}
        <label class="pl-s" style="display:flex;gap:6px;align-items:center"><input type="checkbox" style="min-width:0" ${sHid?'checked':''} onchange="PLUS._sh(this.checked)"> Show handled ones too</label>${isAdm()?'<button class="btn btn-outline" onclick="PLUS._sx()">⬇️ Excel</button>':''}</div>
      ${isE?'':'<div class="pl-note">These SIPs were in the earlier report but are missing from a newer one. They may have been cancelled, bounced, completed, or changed to a new SIP. Please call and check.</div>'}
      <div class="pl-wrap" style="max-height:66vh"><table class="pl-t"><thead><tr><th>${isE?'Ends on':'Missing since'}</th><th>Client</th><th>Scheme</th><th class="n">Amount</th><th>RM</th><th>Contact</th><th></th></tr></thead><tbody>
      ${shown.map(x=>{ const m=markOf(sipKey(x)), k=!isE?(x.fresh||x.doneEnd?'blue':'red'):x.left<=15?'red':x.left<=30?'peach':x.left<=60?'lemon':'aqua'; return `<tr class="w ${m?'dim':''}" style="${wc(k)}"><td><b>${fmtDate(isE?x.end:x.on)}</b> <span class="pl-s" style="margin-left:6px">${isE?`<span style="color:${x.left<=15?'#b91c1c':x.left<=30?'#b45309':'#64748b'};font-weight:700">${x.left===0?'today':x.left+' days left'}</span>`:x.doneEnd?'Completed — end date reached':x.fresh?'New SIP also started':'Stopped early or date not known'}</span></td>
        <td><span class="pl-nm" onclick="viewClient('${js(x.cid)}','mf')">${esc(x.name)}</span></td><td class="cut" style="max-width:290px" title="${esc(x.scheme)}${x.day?' · SIP date '+esc(x.day):''}${x.trxn?' · Trxn '+esc(x.trxn):''}">${esc(x.scheme)}</td><td class="n">₹${nf(x.amount)}</td><td>${esc(x.rm||'—')}</td><td>${contact(x.mobile)}</td>
        <td style="white-space:nowrap">${m?`<span class="pl-s">${m.s==='RN'?'✅ Renewed':'✕ Not continuing'} — ${esc(m.by)}, ${fmtDate(m.at)}</span> <button class="pl-b" onclick="PLUS._mark('${js(sipKey(x))}','')">Undo</button>`:`${editB(x.cid,'mf')}<button class="pl-b" style="color:#166534" onclick="PLUS._mark('${js(sipKey(x))}','RN')">Renewed</button><button class="pl-b" onclick="PLUS._mark('${js(sipKey(x))}','NC')">Not continuing</button>`}</td></tr>`; }).join('')||`<tr><td colspan="7" class="pl-empty">${isE?'No SIP is ending in this period 👍':'No stopped SIP recorded. The list starts from the next Running SIP Report import.'}</td></tr>`}
      </tbody></table>${more('sip-alerts',L.length,shown.length)}</div>`;
  }
  function sx(){ if(!isAdm()) return; const isE=sTab==='end', L=(isE?sipEnding(sDays).L:sipStopped()).filter(x=>!sRm||x.rm===sRm);
    dnXlsx((isE?'SIP_Ending_':'SIP_Stopped_')+today()+'.xlsx',isE?'SIPs ending in '+sDays+' days':'Stopped SIPs',[{header:isE?'Ends On':'Missing Since',width:14},{header:'Client',width:28},{header:'Mobile',width:13},{header:'Scheme',width:44},{header:'Amount',width:10},{header:'RM',width:12},{header:'Status',width:18}],
      L.map(x=>{ const m=markOf(sipKey(x)); return [fmtDate(isE?x.end:x.on),x.name,x.mobile||'',x.scheme,x.amount,x.rm,m?(m.s==='RN'?'Renewed':'Not continuing'):'Open']; })); }

  // ══ 7. ☀️ MY DAY ════════════════════════════════════════════════════════
  const DK={sq:['🔻 Square-off','#fee2e2','#b91c1c',0], bd:['🎂 Birthday','#fce7f3','#be185d',1], fu:['📞 Follow-up today','#dbeafe','#1d4ed8',2], se:['⏳ SIP ending','#fef3c7','#92400e',3], ss:['🛑 SIP stopped','#ffedd5','#c2410c',3.5], od:['⚠️ Overdue follow-up','#f1f5f9','#475569',4]};
  const DC={sq:'red',bd:'rose',fu:'blue',se:'lemon',ss:'peach',od:'slate'};
  let dTab='', dRm='';
  function dayItems(){
    const t=today(), y=+t.slice(0,4), by={}, L=[];
    const add=(k,seg,c,rm,tx,x)=>{
      const m=mob(c.mobile), id=(m?m+'|'+nm(c.name):seg+'|'+c.id), r=by[id]||(by[id]={id,name:c.name||'—',mobile:m,rm,act:null,tags:[],last:'',rmk:''}, L.push(by[id]), by[id]);
      r.tags.push({k,tx,done:!!(x&&x.done)}); const lc=String(c.last_call_date||'').slice(0,10); if(lc>r.last) r.last=lc; if(!r.rmk&&c.remarks) r.rmk=c.remarks; if(!r.act||r.act[0]==='op') r.act=[seg,c.id]; if(!r.mobile&&m) r.mobile=m;
    };
    const E=getActiveEqClients(), M=getMyMfClients(), cm={}; (DB.get('eq_clients')||[]).forEach(c=>{ if(c.code) cm[up(c.code)]=c; });
    const fu=(seg,c,rm)=>{ const n=String(c.next_call||'').slice(0,10); if(!n||n>t||c.do_not_call) return; if(n===t) add('fu',seg,c,rm,'Today'); else add('od',seg,c,rm,fmtDate(n)); };
    E.forEach(c=>fu('equity',c,rmOf(c.rm,'eq'))); M.forEach(c=>fu('mf',c,rmOf(c.rm,'mf'))); getMyLeads().forEach(c=>fu('lead',c,rmOf(c.rm,'eq')));
    if(typeof getMyOpEntries==='function') getMyOpEntries().forEach(c=>fu('op',{...c,name:c.client_name||c.name,mobile:c.mobile||c.client_mobile},rmOf(c.rm,'eq')));
    try{ const rows=sqMyRows().filter(r=>!r.bal && r.sqDate && r.sqDate>=t), ds=[...new Set(rows.map(r=>r.sqDate))].sort().filter(d=>dGap(t,d)<=4).slice(0,2);
      rows.filter(r=>ds.includes(r.sqDate)).forEach(r=>{ const c=cm[up(r.code)]||{id:r.code,name:r.name}; add('sq','equity',c,rmOf(r.dealer,'eq'),(r.sqDate===t?'Today':fmtDate(r.sqDate))+(r.debit?' · ₹'+nf(Math.round(Math.abs(r.debit))):'')); });
    }catch(e){ console.log('my day sq err',e); }
    const bd=(seg,c,rm)=>{ if(c.dob && String(c.dob).slice(5,10)===t.slice(5)) add('bd',seg,c,rm,c.bday_wish&&c.bday_wish.y===y?'Wished':'Wish today',{done:c.bday_wish&&c.bday_wish.y===y}); };
    E.forEach(c=>bd('equity',c,rmOf(c.rm,'eq'))); M.forEach(c=>bd('mf',c,rmOf(c.rm,'mf')));
    const mm={}; M.forEach(c=>mm[c.id]=c);
    sipEnding(60).L.forEach(x=>{ if(!markOf(sipKey(x))) add('se','mf',mm[x.cid],x.rm,fmtDate(x.end)+' · ₹'+nf(x.amount)); });
    sipStopped().forEach(x=>{ if(!markOf(sipKey(x)) && dGap(x.on,t)<=15 && !x.fresh && mm[x.cid]) add('ss','mf',mm[x.cid],x.rm,'₹'+nf(x.amount)); });
    L.forEach(r=>{ r.pr=Math.min(...r.tags.map(g=>DK[g.k][3])); r.called=r.last===t; r.done=r.called||r.tags.every(g=>g.done);
      const s={}; r.tags.forEach(g=>{ (s[g.k]=s[g.k]||{k:g.k,tx:[],done:g.done}).tx.push(g.tx); }); r.tags=Object.values(s).map(g=>{ const u=[...new Set(g.tx)]; return {k:g.k,done:g.done,tx:u.length>2?u.slice(0,1)[0]+' +'+(u.length-1)+' more':u.join(', ')}; }).sort((a,b)=>DK[a.k][3]-DK[b.k][3]); });
    return L.sort((a,b)=>(a.done-b.done)||(a.pr-b.pr)||(a.pr===4?b.last.localeCompare(a.last):0)||a.name.localeCompare(b.name));
  }
  const callsToday=()=>{ const t=today(), m={}, s={}; (DB.get('call_logs')||[]).forEach(l=>{ if(l&&l.date===t&&!s[l.id]){ s[l.id]=1; const k=up(l.by); m[k]=(m[k]||0)+1; } }); return m; };
  function renderDay(){
    const box=$('pl-my-day'), A=dayItems(), adm=isAdm(), B=A.filter(r=>!dRm||r.rm===dRm), has=(r,k)=>r.tags.some(g=>g.k===k), L=dTab?B.filter(r=>has(r,dTab)):B, ct=callsToday();
    const open_=B.filter(r=>!r.done).length; cnt('my-day',fmtDate(today()));
    const shown=cap('my-day',L,80);
    let top=absentHtml();
    if(adm && !dRm){ const by={}; staff().forEach(u=>by[u.name.trim()]={}); A.forEach(r=>{ const s=by[r.rm||'No RM']=by[r.rm||'No RM']||{}; if(!r.done) s.n=(s.n||0)+1; r.tags.forEach(g=>{ if(!r.done) s[g.k]=(s[g.k]||0)+1; }); });
      const ks=Object.keys(DK), T={}; const tr=Object.keys(by).sort((a,b)=>(a==='No RM')-(b==='No RM')||a.localeCompare(b)).map(n=>{ const s=by[n], c=ct[up(n)]||0; T.n=(T.n||0)+(s.n||0); T.c=(T.c||0)+c; ks.forEach(k=>T[k]=(T[k]||0)+(s[k]||0));
        return `<tr class="w" style="${wc(n==='No RM'?'slate':colRm(n))}"><td><span class="pl-nm" onclick="PLUS._dr('${js(n)}')">${esc(n)}</span></td><td class="n"><b>${nf(s.n)}</b></td>${ks.map(k=>`<td class="n">${s[k]?nf(s[k]):'—'}</td>`).join('')}<td class="n" style="color:#166534;font-weight:700">${c||'—'}</td></tr>`; }).join('');
      top+=`<div class="pl-h">👥 Team today <small>Click a name to see that RM’s list</small></div><div class="pl-wrap"><table class="pl-t"><thead><tr><th>RM</th><th class="n">Pending clients</th>${ks.map(k=>`<th class="n">${DK[k][0]}</th>`).join('')}<th class="n">✅ Calls logged today</th></tr></thead><tbody>${tr}</tbody><tfoot><tr><td>TOTAL</td><td class="n">${nf(T.n)}</td>${ks.map(k=>`<td class="n">${nf(T[k])}</td>`).join('')}<td class="n">${nf(T.c)}</td></tr></tfoot></table></div>`; }
    const act=r=>{ const [s,id]=r.act; return s==='lead'?`<button class="pl-b" onclick="editLead('${js(id)}')">✏️ Log call</button>`:s==='op'?`<button class="pl-b" onclick="showPage('other-products')">Open</button>`:editB(id,s); };
    const nmH=r=>{ const [s,id]=r.act; return s==='equity'||s==='mf'?`<span class="pl-nm" onclick="viewClient('${js(id)}','${s}')">${esc(r.name)}</span>`:`<b>${esc(r.name)}</b>`; };
    box.innerHTML=top+`<div class="pl-bar">${rmSel('pl-drm',dRm,'PLUS._dr(this.value)')}<span class="pl-note gr" style="margin:0;padding:7px 13px">📋 <b>${nf(open_)}</b> clients pending${adm&&!dRm?'':` · ✅ <b>${nf(ct[up(dRm||CU.name)]||0)}</b> calls logged today`}</span></div>
      <div class="pl-chips"><button class="pl-chip ${!dTab?'on':''}" style="${wc('mint')}" onclick="PLUS._dt('')">All<b>${nf(B.length)}</b></button>${Object.entries(DK).map(([k,v])=>{ const n=B.filter(r=>has(r,k)).length; return n?`<button class="pl-chip ${dTab===k?'on':''}" style="${wc(DC[k])}" onclick="PLUS._dt('${k}')">${v[0]}<b>${nf(n)}</b></button>`:''; }).join('')}</div>
      <div class="pl-wrap" style="max-height:72vh"><table class="pl-t"><thead><tr><th>Client</th><th>Work</th><th>Contact</th>${adm?'<th>RM</th>':''}<th>Last call</th><th>Last remark</th><th></th></tr></thead><tbody>
      ${shown.map(r=>`<tr class="w ${r.done?'dim':''}" style="${wc(DC[r.tags[0].k])}"><td>${nmH(r)}${r.act[0]==='lead'?' <span class="pl-s">Lead</span>':''}${!adm&&r.rm&&up(r.rm)!==up(CU.name)?` <span class="pl-s">🔄 ${esc(r.rm)}</span>`:''}</td>
        <td>${r.tags.map(g=>`<span style="color:${DK[g.k][2]};font-weight:600">${DK[g.k][0]}${g.k==='fu'?'':' <span style="font-weight:500">'+esc(g.tx)+'</span>'}${g.done?' ✓':''}</span>`).join(' &nbsp; ')}</td><td>${contact(r.mobile)}</td>${adm?`<td>${esc(r.rm||'—')}</td>`:''}
        <td style="white-space:nowrap">${r.called?'<b style="color:#166534">✅ Today</b>':r.last?fmtDate(r.last):'<span class="pl-s">Never</span>'}</td><td class="pl-s cut" title="${esc(r.rmk||'')}">${esc(r.rmk||'')}</td><td>${act(r)}</td></tr>`).join('')||`<tr><td colspan="7" class="pl-empty">Nothing pending here 🎉</td></tr>`}
      </tbody></table>${more('my-day',L.length,shown.length)}</div>`;
  }

  // ══ 6. 🔄 BUDDY COVER ═══════════════════════════════════════════════════
  const BUDDY={on:true, pairs:[['Raju','Rohit'],['Puja','Bharat'],['Riya','Khokhan']]};
  const PRES=['Present','Late','Half day'];
  let attAt=0, attToday=null, attDay='', attSig='';           // {HR naam: status} aaj ka
  const buddyCfg=()=>{ const c=doc('buddy_cfg',BUDDY); return {on:c.on!==false, pairs:Array.isArray(c.pairsList)?c.pairsList.map(p=>[p.a,p.b]):(c.pairs||BUDDY.pairs)}; };
  const userBy=n=>(DB.get('users')||[]).find(u=>!u.left_company && (up(u.name)===up(n)||up(u.username)===up(n)||up(String(u.name||'').split(' ')[0])===up(n)));
  // Aaj absent? — 10 baje ka auto-absent ya HR Portal me Absent / Leave likha ho
  function absentNow(u,t){ if(!u) return false; const st=attDay===t&&attToday?attToday[up(u.name)]:undefined; if(PRES.includes(st)) return false; return u.lateAbsentMarked===t || st==='Absent' || st==='Leave'; }
  function buddyPlan(users,t){                     // users (badla jaata hai) → kuch badla?
    const C=buddyCfg(); let ch=false; const want={};
    if(C.on) C.pairs.forEach(([a,b])=>{ const A=userBy(a), B=userBy(b); if(!A||!B) return; const xa=absentNow(A,t), xb=absentNow(B,t); if(xa&&!xb) (want[B.id]=want[B.id]||[]).push(A.id); if(xb&&!xa) (want[A.id]=want[A.id]||[]).push(B.id); });
    users.forEach(u=>{
      const w=(u.buddySkip===t?[]:want[u.id]||[]), cur=u.tempAccess||[], keep=cur.filter(x=>!x.auto || (x.expiry===t && w.includes(x.absentUserId)));
      const add=w.filter(id=>!keep.some(x=>x.absentUserId===id && x.expiry>=t)).map(id=>({absentUserId:id,expiry:t,auto:true}));
      if(keep.length!==cur.length||add.length){ u.tempAccess=keep.concat(add); ch=true; }
    });
    return ch;
  }
  let buddyBusy=false;
  async function buddyTick(force){
    if(!CU||!canUse()||buddyBusy||!DB._firstSyncDone||!window.fdb) return;
    const t=getISTDateStr(), h=getISTHour(), me=up(CU.name);
    if(getISTDayOfWeek()===0||(typeof isHolidayToday==='function'&&isHolidayToday())||h<8.5||h>19) return;
    buddyBusy=true;
    try{
      await getDoc('buddy_cfg',BUDDY); const C=buddyCfg();
      if(!isAdm() && !C.pairs.some(p=>p.some(n=>userBy(n)&&up(userBy(n).name)===me))) return;
      const P=[].concat(...C.pairs).map(userBy).filter(Boolean);
      // attendance sirf tab padho jab kisi ka pata baaki ho (30 min me ek baar)
      const open_=attDay!==t||!attToday||P.some(u=>!PRES.includes(attToday[up(u.name)]));
      const sg=P.map(u=>u.lateAbsentMarked||'').join();   // kisi ne late login kiya / 10 baje absent hua → turant dobara padho
      if(C.on && open_ && (force||attDay!==t||sg!==attSig||Date.now()-attAt>30*60000)){ attSig=sg;
        const d=await fdb.collection('hr_data').doc('attendance').get(), A=(d.exists&&d.data()&&d.data().data)||{}, N=await getLiveHrNames(), m={};
        (DB.get('users')||[]).forEach(u=>{ const r=(A[matchHrName(u,N)]||[]).find(x=>x.date===t); if(r) m[up(u.name)]=r.status; });
        attToday=m; attDay=t; attAt=Date.now();
      }
      if(buddyPlan(JSON.parse(JSON.stringify(DB.get('users')||[])),t)){
        const r=await DB.mutateUsers(us=>buddyPlan(us,t)?undefined:false);
        if(r.ok&&!r.aborted){ try{ populateRmDropdowns(); if(isAdm()&&curPage()==='admin') renderAdmin(); }catch(_){} rerender(); }
      }
      tellCover(t);
    }catch(e){ console.log('buddy err',e); } finally{ buddyBusy=false; }
  }
  const coverOf=(u,t)=>((u&&u.tempAccess)||[]).filter(x=>x.auto&&x.expiry===t).map(x=>(DB.get('users')||[]).find(z=>z.id===x.absentUserId)).filter(Boolean);
  function tellCover(t){                           // buddy ko ek hi baar batao
    if(isAdm()) return; const me=(DB.get('users')||[]).find(u=>u.id===CU.id), L=coverOf(me,t); if(!L.length) return;
    const k='dn_cover_'+CU.id+'_'+t, ids=L.map(u=>u.id).join(); try{ if(localStorage.getItem(k)===ids) return; localStorage.setItem(k,ids); }catch(_){}
    const n=L.map(u=>u.name).join(', ');
    popup('🔄 Cover for today',`<p style="font-size:.92rem;line-height:1.6"><b>${esc(n)}</b> is absent today. Their clients are open to you for today, so please take their follow-ups and calls too. 🙏</p><p class="pl-s" style="margin-top:8px">This ends by itself tonight, or soon after ${esc(n)} logs in.</p>`,`<button class="btn btn-teal" onclick="closeModal('plPop');showPage('my-day')">☀️ Open My Day</button>`);
  }
  function absentHtml(){
    const t=getISTDateStr(), us=DB.get('users')||[];
    if(!isAdm()){ const L=coverOf(us.find(u=>u.id===CU.id),t); return L.length?`<div class="pl-note am">🔄 <b>${esc(L.map(u=>u.name).join(', '))}</b> is absent today — their clients are included in your list.</div>`:''; }
    const out=[], un=[]; us.forEach(u=>coverOf(u,t).forEach(a=>out.push(`<b>${esc(a.name)}</b> → ${esc(u.name)}`)));
    const C=buddyCfg(); if(C.on) C.pairs.forEach(([a,b])=>{ const A=userBy(a),B=userBy(b); if(A&&B&&absentNow(A,t)&&absentNow(B,t)) un.push(`${esc(A.name)} and ${esc(B.name)}`); });
    return (out.length?`<div class="pl-note am">🔄 Absent today, clients given to buddy: ${out.join(' · ')}</div>`:'')+(un.length?`<div class="pl-note rd">⚠️ Both buddies are absent: ${un.join(' · ')}. Please give their clients to someone from <b>Users & Settings → 🔄 Temp</b>.</div>`:'');
  }
  let bEdit=null;
  async function renderBuddy(){
    const box=$('pl-buddy'); if(!box||!isAdm()) return; await getDoc('buddy_cfg',BUDDY); const C=bEdit||buddyCfg(), N=staff().map(u=>u.name.trim()).sort();
    const s=(v,i,j)=>`<select onchange="PLUS._bs(${i},${j},this.value)"><option value="">— RM —</option>${[...new Set(N.concat(userBy(v)?[userBy(v).name]:v?[v]:[]))].map(n=>`<option ${up(n)===up(userBy(v)?userBy(v).name:v)?'selected':''}>${esc(n)}</option>`).join('')}</select>`;
    box.innerHTML=`<div class="card" style="margin-top:18px;border:1px solid var(--border);border-radius:12px;padding:18px;max-width:760px"><h3 style="margin:0 0 6px">🔄 Automatic cover for absent RMs</h3>
      <p style="color:var(--gray);font-size:.85rem;margin:0 0 12px">When an RM is marked Absent (10:00 AM rule, or Absent / Leave in the HR Portal), their clients open to the buddy for that day only. It is removed soon after the RM logs in.</p>
      <label style="font-weight:700;font-size:.88rem;display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" ${C.on?'checked':''} onchange="PLUS._bo(this.checked)"> Turned on</label>
      ${C.pairs.map((p,i)=>`<div class="pl-bar" style="margin-bottom:6px">${s(p[0],i,0)} ↔ ${s(p[1],i,1)} <button class="pl-b" onclick="PLUS._bx(${i})">✕</button></div>`).join('')}
      <div style="margin-top:10px"><button class="pl-b" onclick="PLUS._ba()">＋ Add pair</button> <button class="btn btn-primary" onclick="PLUS._bsave()">💾 Save</button></div></div>`;
  }
  const bE=f=>{ bEdit=bEdit||JSON.parse(JSON.stringify(buddyCfg())); f(bEdit); renderBuddy(); };
  async function bsave(){ const C=bEdit||buddyCfg(), P=C.pairs.filter(p=>p[0]&&p[1]&&p[0]!==p[1]), all=[].concat(...P).map(up);
    if(new Set(all).size!==all.length){ toast('Each RM can be in only one pair','error'); return; }
    try{ await ready(); await col().doc('buddy_cfg').set({data:{on:C.on,pairsList:P.map(p=>({a:p[0],b:p[1]}))},updated:new Date().toISOString()});   // Firestore me array ke andar array nahi chalta
      bEdit=null; await getDoc('buddy_cfg',BUDDY,true); toast('✅ Saved','success'); renderBuddy(); buddyTick(true); }catch(e){ toast('Could not save: '+(e.message||e),'error'); } }

  // ══ 5. 🏅 SCORECARD ═════════════════════════════════════════════════════
  // 2-Jan-2027 (Dilip): MF RM = Megha + Rajni · Anjali = back office (January 2027 se) — uska mobile record nahi hota: points MF, SIP, demat, other products, CRM me log ki hui call (bina PBX jaanch) aur time par
  const nm1=n=>up(n).split(/\s+/)[0], isMfRm=n=>['MEGHA','RAJNI'].includes(nm1(n)), isBo=n=>nm1(n)==='ANJALI'&&cM>='2027-01', BIZ=['br','talk'];      // back office ka kaam nahi: brokerage aur talk time (recording nahi). MF, SIP, demat, other products — sab bechti hai
  const fix0=(n,k)=>isBo(n)?BIZ.includes(k):isMfRm(n)&&k==='br';
  let cDm={A:0,P:0,U:0,N:0}, cM='', cRun=0, cRows=[], cTab='pts', cBad=false, cSort={calls:'ok',mf:'sT',sip:'nT'};
  const isLate=r=>{ if(r.status==='Late') return true; if(r.status!=='Present'||!r.in) return false; const [h,m]=r.in.split(':').map(Number), sat=new Date(r.date+'T00:00:00').getDay()===6; return h*60+m>=(sat?616:540); };   // HR Portal wala hi niyam
  // HR Portal ka late-fine niyam (inc_rates.lateRules): mahine ka average In is samay se pehle ho to pehle N late din maaf
  const hm_=t=>{ const a=String(t||'').split(':').map(Number); return a.length<2||isNaN(a[0])||isNaN(a[1])?null:a[0]*60+a[1]; };
  function lateFree(L,rules){
    const avg=sat=>{ const a=L.filter(x=>(x.status==='Present'||x.status==='Late')&&(d=>d&&(d===6)===sat)(new Date(x.date+'T00:00:00').getDay())).map(x=>hm_(x.in)).filter(v=>v!==null); return a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length):null; }, A={wd:avg(false),sat:avg(true)};
    return Math.max(0,...(Array.isArray(rules)?rules:[{basis:'wd',before:'08:55',waive:5}]).map(q=>{ const a=q.basis==='sat'?A.sat:A.wd, l=hm_(q.before); return a!==null&&l!==null&&a<l?+q.waive||0:0; }));
  }
  async function renderScore(){
    const box=$('pl-scorecard'), months=[]; for(let d=new Date(today().slice(0,7)+'-01T12:00:00'),i=0;i<12;i++){ const m=d.getFullYear()+'-'+pad(d.getMonth()+1); if(m<'2026-06') break; months.push(m); d.setMonth(d.getMonth()-1); }
    if(!cM) cM=months[0];
    box.innerHTML=`<div class="pl-bar"><select onchange="PLUS._cm(this.value)">${months.map(m=>`<option value="${m}" ${m===cM?'selected':''}>${new Date(m+'-01T12:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'})}</option>`).join('')}</select>${isAdm()?'<button class="btn btn-outline" onclick="PLUS._cx()">⬇️ Excel</button>':''}<span id="pl-cst" class="pl-s"></span></div><div class="pl-chips" id="pl-ctabs"></div><div id="pl-cb"><div class="pl-empty">⏳ Calculating…</div></div>`;
    const run=++cRun, m=cM, st=$('pl-cst'), N=await getLiveHrNames().catch(()=>[]), us=staff().concat((DB.get('users')||[]).filter(u=>u.role==='backoffice'&&!u.left_company&&nm1(u.name)==='ANJALI')).filter(u=>!['DILIP','OFFICE'].includes(up(u.name))), R={};      // Dilip / Office RM nahi hain      // 2-Jan-2027 (Dilip): sabhi RM ka scorecard sabhi ko dikhe
     us.forEach(u=>R[up(u.name)]={name:u.name.trim(),hr:matchHrName(u,N)});
    const G=(rm,seg)=>R[up(rmOf(rm,seg))];
    const num=(r,k,v)=>{ if(r) r[k]=(r[k]||0)+v; };
    // Approved aur Pending alag-alag (Declined kahin nahi). s=sales r=redemption n=new SIP x=SIP stop
    const inM=e=>String(e.date||'').slice(0,7)===m, stt=e=>e.status==='Approved'?'A':e.status==='Declined'?'':'P';
    getMfBizEntries().forEach(e=>{ const z=stt(e); if(!z||!inM(e)) return; const r=G(e.rm,'mf'), a=+e.amount||0, k=e.type==='SIP'?'n':e.type==='SIP Stop'?'x':e.type==='Redemption'?'r':RMSUM.SALES_TYPES.includes(e.type)?'s':''; if(!k) return; num(r,k+z,a); num(r,k+z+'c',1); if(r&&k==='s'){ const q='ty'+z; r[q]=r[q]||{}; r[q][e.type]=(r[q][e.type]||0)+a; } });
    cDm={A:0,P:0,U:0,N:0};      // U = kisi RM ne claim nahi kiya · N = approved par Opening RM khaali
    getEqDematEntries().forEach(e=>{ const z=stt(e), o=String(e.opening_rm||'').trim(); if(!z||!inM(e)) return; if(!o&&z==='P'){ cDm.U++; return; } cDm[z]++; if(!o){ cDm.N++; return; }      // point SIRF Opening RM ko — client ke RM ko nahi
      num(R[up(rmOf(o,'eq'))]||R[up(rmOf(o,'mf'))],z==='A'?'dm':'dmP',1); });
    const fail=[];
    // 📦 Other Products: Active = bik gaya, Pending = baaki, Closed nahi. Ginti products ki (premium / FD / loan ki rakam ek jaisi nahi hoti)
    const op=(async()=>{ try{ (await getDoc('other_products',[],true)||[]).forEach(e=>{ if(!e||!inM(e)||!['Active','Pending'].includes(e.status||'Active')) return; const o=e.rm, x=R[up(rmOf(o,'eq'))]||R[up(rmOf(o,'mf'))], z=e.status==='Pending'?'opP':'op'; num(x,z,1); num(x,z+'a',+e.amount||0); }); }catch(e){ console.log('score op err',e); fail.push('other products'); } })();
    const hr=(async()=>{ try{ await ready(); const g=k=>fdb.collection('hr_data').doc(k).get().then(d=>(d.exists&&d.data()&&d.data().data)||{}); const [A,B,I]=await Promise.all([g('attendance'),g('mfsip_by_month'),g('inc_rates').catch(()=>({}))]);
      Object.values(R).forEach(r=>{ const L=(A[r.hr]||[]).filter(x=>x.date&&x.date.startsWith(m)&&x.date<=today()); r.att=L.length>0; r.pr=L.filter(x=>PRES.includes(x.status)).length; r.hf=L.filter(x=>x.status==='Half day').length; r.lt=L.filter(isLate).length; r.lf=Math.min(r.lt,lateFree(L,I.lateRules)); r.lc=r.lt-r.lf; r.ab=L.filter(x=>(x.status==='Absent'||x.status==='Leave')&&!_holidaySet.has(x.date)).length; const b=(B[m]||{})[r.hr]; if(b&&b.brok!=null) r.br=+b.brok||0; }); }catch(e){ console.log('score hr err',e); fail.push('attendance and brokerage'); } })();
    const pb=(async()=>{ try{ if(!window.PBX||!PBX.monthStats) return; const S=await PBX.monthStats(m,(d,ds)=>{ if(run===cRun) st.textContent=`Checking calls: day ${ds.indexOf(d)+1} of ${ds.length}`; },true); Object.keys(S.by).forEach(k=>{ if(R[k]) R[k].c=S.by[k]; }); Object.keys(S.logged||{}).forEach(k=>{ if(R[k]) R[k].lg=S.logged[k]; }); R.__d=S.days.length; }catch(e){ console.log('score pbx err',e); fail.push('calls'); } })();
    await Promise.all([hr,pb,op,getDoc('rm_awards',{},true),getDoc('rm_points_cfg',{},true)]); if(run!==cRun||curPage()!=='scorecard') return;
    const days=R.__d||0; delete R.__d; st.innerHTML=fail.length?`<span style="color:#b91c1c;font-weight:700">⚠️ Could not load: ${fail.join(', ')}. Please try again.</span>`:`📞 PBX files available for ${days} day(s) of this month`;
    cBad=fail.length>0; cDays=days;
    const ZERO={n:0,ok:0,fam:0,bad:0,c:0,talk:0};
    cRows=Object.values(R).map(r=>{ const c=nm1(r.name)==='ANJALI'?null:r.c||(days&&(m>='2027-01'||!['MEGHA','RAJNI','ANJALI'].includes(nm1(r.name)))?ZERO:null);   // Megha / Anjali: PBX me na ho to 'pata nahi', zero nahi
      return {...r, n:c?c.n:null, ok:c?c.ok+c.fam:null, pct:c&&c.n?Math.round(100*(c.ok+c.fam)/c.n):null, bad:c?c.bad:null, con:c?c.c:null, talk:c?c.talk:null}; });
    cRows.forEach(r=>{ ['s','r','n','x'].forEach(k=>['','c'].forEach(q=>{ r[k+'A'+q]=r[k+'A'+q]||0; r[k+'P'+q]=r[k+'P'+q]||0; r[k+'T'+q]=r[k+'A'+q]+r[k+'P'+q]; })); r.nN=r.nA-r.xA; r.nNc=r.nAc-r.xAc; r.dm=r.dm||0; r.op=r.op||0; r.opP=r.opP||0; });
    drawScore();
  }
  const hms=s=>{ const h=Math.floor(s/3600), m=Math.round((s%3600)/60); return h?`${h}h ${m}m`:`${m}m`; };
  const rup=v=>(v<0?'−₹':'₹')+nf(Math.abs(Math.round(v)));
  const Q=v=>v==null?'—':nf(v), fm=v=>v?rup(v):'—', fs=k=>(v,r)=>r[k+'c']?`${nf(r[k+'c'])} <span class="pl-s">· ${rup(v)}</span>`:'—', at=(v,r)=>r.att?nf(v):'—';
  // col = [key, naam, samjhao, format, low?, group]
  const COLS={
    calls:[['n','Clients called','Clients logged in the CRM, counted day by day',Q],['ok','✅ Verified','Found in the PBX (own call or family member)',Q],['pct','Verified %','',v=>v==null?'—':v+'%'],['bad','❌ Not in PBX','',Q,1],['con','Connected calls','All connected PBX calls by this RM',Q],['talk','Talk time','',v=>v==null?'—':hms(v)],['dm','Demat opened','Approved. Pending ones are shown in brackets.',(v,r)=>nf(v)+(r.dmP?` <span class="pl-s">(+${nf(r.dmP)} pending)</span>`:'')],['op','Other products sold','From the Other Products page: Active entries. Pending ones are shown in brackets.',(v,r)=>nf(v)+(r.opa?` <span class="pl-s">· ${rup(r.opa)}</span>`:'')+(r.opP?` <span class="pl-s">(+${nf(r.opP)} pending)</span>`:'')],['br','Brokerage','From the HR Portal, once the month’s file is applied',v=>v==null?'—':rup(v)],['pr','Present days','Includes half days',at],['lt','Late days','HR Portal rule: 9:00 AM, Saturday 10:16 AM. Free days by the HR late-fine rule are shown in brackets.',(v,r)=>r.att?nf(v)+(r.lf?` <span class="pl-s">(${nf(r.lf)} free)</span>`:''):'—',1],['ab','Absent days','',at,1]],
    mf:[['sA','Approved','',fm,0,'💰 MF sales'],['sP','Pending','Not approved yet',fm,2,'💰 MF sales'],['sT','Total','Approved + Pending',fm,0,'💰 MF sales'],['rA','Approved','',fm,1,'📤 Redemption'],['rP','Pending','Not approved yet',fm,2,'📤 Redemption'],['rT','Total','Approved + Pending',fm,1,'📤 Redemption'],['sN','Net for points','Approved sales that count for points − approved redemption',v=>v?rup(v):'0',0,'= Net']],
    sip:[['nA','Approved','',fs('nA'),0,'🔁 New SIP'],['nP','Pending','Not approved yet',fs('nP'),2,'🔁 New SIP'],['nT','Total','Approved + Pending',fs('nT'),0,'🔁 New SIP'],['xA','Approved','',fs('xA'),1,'🛑 SIP stop'],['xP','Pending','Not approved yet',fs('xP'),2,'🛑 SIP stop'],['xT','Total','Approved + Pending',fs('xT'),1,'🛑 SIP stop'],['nN','Net approved','Approved new SIPs − approved SIP stops. The number is used for points.',(v,r)=>`${r.nNc<0?'−':''}${nf(Math.abs(r.nNc))} <span class="pl-s">· ${rup(v)}</span>`,0,'= Net']]
  };
  const you=r=>!isAdm()&&up(r.name)===up(CU.name)?' <span class="pl-s">(You)</span>':'';
  function scTable(t){
    const C=COLS[t], sk=cSort[t], L=cRows.slice().sort((a,b)=>((b[sk]==null?-1e15:b[sk])-(a[sk]==null?-1e15:a[sk]))||a.name.localeCompare(b.name)), best={};
    if(L.length>1) C.forEach(c=>{ if(c[4]) return; const m=Math.max(...L.map(r=>r[c[0]]==null?-1:r[c[0]])); if(m>0) best[c[0]]=m; });
    const T={att:true}; L.forEach(r=>Object.keys(r).forEach(k=>{ if(typeof r[k]==='number') T[k]=(T[k]||0)+r[k]; })); T.pct=T.n?Math.round(100*T.ok/T.n):null;
    const gs=[]; C.forEach(c=>{ if(!c[5]) return; const g=gs[gs.length-1]; g&&g[0]===c[5]?g[1]++:gs.push([c[5],1]); });
    const edge=i=>C[i][5]&&(!i||C[i-1][5]!==C[i][5])?'border-left:1px solid #cbd5e1;':'';
    return `<div class="pl-wrap"><table class="pl-t pl-sc"><thead>${gs.length?`<tr><th rowspan="2">RM</th>${gs.map(g=>`<th colspan="${g[1]}" style="text-align:center;border-left:1px solid rgba(255,255,255,.25)">${g[0]}</th>`).join('')}</tr><tr>`:'<tr><th>RM</th>'}${C.map(([k,n,h])=>`<th class="n" style="cursor:pointer" title="${esc(h||'Click to sort')}" onclick="PLUS._cs('${t}','${k}')">${n}${sk===k?' ▼':''}</th>`).join('')}</tr></thead><tbody>
      ${L.map(r=>`<tr class="w" style="${wc(colRm(r.name))}"><td><b>${esc(r.name)}</b>${you(r)}</td>${C.map((c,i)=>`<td class="n" style="${edge(i)}${best[c[0]]&&r[c[0]]===best[c[0]]?'color:#047857;font-weight:800':c[4]===1&&r[c[0]]?'color:#b91c1c':c[4]===2&&r[c[0]]?'color:#b45309':/^[sn]N$/.test(c[0])&&r[c[0]]<0?'color:#b91c1c;font-weight:800':''}">${c[3](r[c[0]],r)}</td>`).join('')}</tr>`).join('')}</tbody>
      ${L.length>1?`<tfoot><tr><td>TOTAL</td>${C.map((c,i)=>`<td class="n" style="${edge(i)}">${c[3](T[c[0]]==null?null:T[c[0]],T)}</td>`).join('')}</tr></tfoot>`:''}</table></div>`;
  }
  // ── 🏆 Points + awards (2-Jan-2027, Dilip) — January 2027 se ──
  const AW_FROM='2027-01';
  // [key, naam, value(r, pending bhi?), format, target ka unit]
  const hr_=v=>(Math.round(v*10)/10)+'h';
  const PT=[['br','Brokerage',r=>r.br||0,rup,'₹'],['sN','MF net sales',(r,p)=>r.sN+(p?r.sNP:0),rup,'₹'],['nNc','Net SIPs',(r,p)=>r.nNc+(p?r.nPc-r.xPc:0),nf,'no.'],['dm','Demat opened',(r,p)=>r.dm+(p?r.dmP||0:0),nf,'no.'],['op','Other products',(r,p)=>r.op+(p?r.opP:0),nf,'no.'],['ok','Verified calls',r=>isBo(r.name)?r.lg||0:r.ok||0,nf,'no.'],['talk','Talk time',r=>(r.talk||0)/3600,hr_,'hours']];
  // ⚙️ Points ki setting (sirf Admin badal sakta hai). Har setting kisi mahine SE lagti hai — declare ho chuka mahina kabhi nahi badalta.
  //    crm_data/rm_points_cfg {data:{'2027-01':{w,types,gate,pen,rep,min,minC,minS,gift,tg:{RAJU:{br,sN,…}}}}}   tg me 0 = ye kaam is RM ka nahi
  // w = Equity + MF RM · w2 = sirf MF wale RM (jinka brokerage aur demat target 0). Calls PBX me na ho to unke points MF / SIP me: 30:30 → 45:45
  const CFG0={w:{br:25,sN:15,nNc:15,dm:10,op:0,ok:15,talk:10,day:10},w2:{br:0,sN:30,nNc:30,dm:0,op:0,ok:20,talk:10,day:10},w3:{br:0,sN:20,nNc:20,dm:10,op:20,ok:20,talk:0,day:10},types:['Lumpsum','Additional Buy','SIP Bounce Buy'],gate:90,gate2:90,cf:'2027-01',pen:1,rep:true,min:50,minC:300,minS:2,tg:{},gift:{rm:'₹2,000 voucher + trophy',call:'₹1,000 voucher',sip:'₹1,000 voucher'}};
  function cfgOf(m){ const D=doc('rm_points_cfg',{}), k=Object.keys(D).filter(x=>D[x]&&D[x].w).sort(), u=k.filter(x=>x<=m).pop()||(m<AW_FROM?(k.includes(AW_FROM)?AW_FROM:k[0]):''), c=u?D[u]:{}; return {...CFG0,...c,w:{...CFG0.w,...(c.w||{})},w2:{...CFG0.w2,...(c.w2||{})},w3:c.w3&&'op' in c.w3?{...CFG0.w3,...c.w3}:{...CFG0.w3},tg:c.tg||{},gift:{...CFG0.gift,...(c.gift||{})}}; }
  // ⚖️ Nyay: har RM ka target uske kaam ke hisaab se. Admin ne na rakha ho to ye shuruaati target:
  //    Equity + MF wale RM alag, sirf MF wale (Megha, Anjali) alag — jiske paas equity client hi nahi uska brokerage / demat nahi gina jaata.
  const TG_BO={br:0,sN:300000,nNc:3,dm:1,op:3,ok:200,talk:0}, TG_EQ={br:150000,sN:500000,nNc:5,dm:5,op:3,ok:500,talk:30}, TG_MF={br:0,sN:1000000,nNc:10,dm:2,op:3,ok:200,talk:10};
  let _bkAt=0,_bk={};
  function book(){ if(Date.now()-_bkAt>20000){ _bk={}; _bkAt=Date.now(); const a=(k,f,g)=>(DB.get(k)||[]).forEach(c=>{ const n=up(rmOf(c.rm,g)); (_bk[n]=_bk[n]||{e:0,m:0})[f]++; }); a('eq_clients','e','eq'); a('mf_clients','m','mf'); } return _bk; }
  function tgDef(name){ if(isBo(name)) return {...TG_BO}; if(isMfRm(name)) return {...TG_MF}; const u=staff().find(x=>up(x.name)===up(name))||{}, b=book()[up(name)]||{e:0,m:0}, sg=u.segments||[], none=!b.e&&!b.m, e=b.e>=10||(none||!b.m||b.e*5>=b.m)&&sg.includes('equity'), m=b.m>=10||sg.includes('mf');
    const t={...(e?TG_EQ:TG_MF)}; if(!m){ t.sN=0; t.nNc=0; } return t; }
  function tgOf(name,C){ let t=(C.tg||{})[up(name)]||{}; if(isMfRm(name)&&t.br>0) t={}; if(isBo(name)&&!('op' in t)) t=t.ok>0?{ok:t.ok}:{};      // MF RM ke zamane ka target
        // Equity RM samajh kar rakha purana target
    t={...tgDef(name),...t}; BIZ.forEach(k=>{ if(fix0(name,k)) t[k]=0; }); return t; }
  const AWD={rm:['🏆','RM of the Month'],call:['📞','Calling Star'],sip:['🔁','SIP Star']};
  const mName=m=>new Date(m+'-01T12:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'});
  const one=v=>(Math.round(v*10)/10).toFixed(1);
  const wOf=(C,n,t)=>isBo(n)?C.w3:mfOnly(t)?C.w2:C.w, wOn=(C,k)=>C.w[k]>0||C.w2[k]>0||C.w3[k]>0, mfOnly=t=>!t.br;
  function points(){
    const C=cfgOf(cM), A=doc('rm_awards',{}), pm=dShift(cM+'-01',-1).slice(0,7), prev=((A[pm]||{}).w||[]).find(x=>x.k==='rm');
    const L=cRows.map(r=>{
      const tg=tgOf(r.name,C), mfo=mfOnly(tg), bo=isBo(r.name), mob9=mfo||['MEGHA','RAJNI','ANJALI'].includes(nm1(r.name)), gt=mfo?C.gate2:C.gate;
      const mobile=!bo&&(!cDays||mob9&&cM<C.cf&&!r.n), nog=mobile||(!tg.ok&&!tg.talk);      // MF mobile C.cf mahine se PBX me hai: uske baad call log na ho to 0 hi milega
      const cw=wOf(C,r.name,tg);
      const on=PT.filter(p=>cw[p[0]]>0&&tg[p[0]]>0&&!(mobile&&(p[0]==='ok'||p[0]==='talk'))), sum=on.reduce((t,p)=>t+cw[p[0]],0), f=sum?(100-cw.day)/sum:0;   // jo kaam uska nahi, uske points baaki kaam me bant jaate hain
      const q={r,tg,bo,w:{},p:{},pp:{},over:0,biz:on.some(p=>['br','sN','nNc','dm','op'].includes(p[0]))};
      on.forEach(p=>{ const k=p[0], W=cw[k]*f, a=Math.max(0,p[2](r))/tg[k], b=Math.max(0,p[2](r,true))/tg[k]; q.w[k]=W; q.p[k]=W*Math.min(1,a); q.pp[k]=W*Math.min(1,b); q.over+=W*a; });
      if(cw.day){ q.w.day=cw.day; q.p.day=q.pp.day=r.att&&r.pr?Math.max(0,cw.day-r.lc*C.pen):0; }
      const add=o=>Object.values(o).reduce((a,b)=>a+b,0); q.t=add(q.p); q.tp=add(q.pp);
      q.no=bo?'Back office — separate':!q.biz?'No business target':C.rep&&prev&&up(prev.rm)===up(r.name)?'Won last month':!nog&&gt&&r.pct==null?'No call log in PBX days':!nog&&gt&&r.pct<gt?`Verified ${r.pct}% — needs ${gt}%`:Math.round(q.t*10)/10<C.min?`Needs ${C.min} points`:''; return q; }).sort((a,b)=>a.bo-b.bo||b.t-a.t||b.over-a.over||a.r.name.localeCompare(b.r.name));
    const W=[], used=new Set(), pick=(k,l,f)=>{ const x=l.find(y=>!used.has(y.r.name)); if(x){ used.add(x.r.name); W.push({k,rm:x.r.name,val:f(x)}); } };
    pick('rm',L.filter(x=>!x.no&&x.t>0),x=>one(x.t)+' points');
    pick('call',L.filter(x=>x.r.ok>0&&x.r.ok>=C.minC).sort((a,b)=>b.r.ok-a.r.ok),x=>nf(x.r.ok)+' verified calls');
    pick('sip',L.filter(x=>x.r.nNc>0&&x.r.nNc>=C.minS).sort((a,b)=>b.r.nNc-a.r.nNc||b.r.nN-a.r.nN),x=>nf(x.r.nNc)+' net SIPs');
    return {L,W,C};
  }
  let cPend=false, cDays=0;
  function ptsHtml(){
    const {L,W,C}=points(), A=doc('rm_awards',{}), D=A[cM], cur=today().slice(0,7), live=cM>=cur, trial=cM<AW_FROM, show=D?D.w:W;
    const head=D?`🎉 Winners of ${mName(cM)}`:trial?`🧪 Trial for ${mName(cM)} <small>Who would have won. Awards start from January 2027.</small>`:live?`🏁 Leading now — ${mName(cM)} <small>This changes until the month ends</small>`:`⏳ ${mName(cM)} — result not declared yet`;
    const win=`<div class="pl-h">${head}</div><div class="pl-wrap"><table class="pl-t"><tbody>${['rm','call','sip'].map(k=>{ const x=show.find(y=>y.k===k), a=AWD[k]; return `<tr class="w" style="${wc({rm:'lemon',call:'blue',sip:'mint'}[k])}"><td style="width:230px;font-weight:700">${a[0]} ${a[1]}</td><td style="font-size:1rem;font-weight:800;color:var(--navy)">${x?esc(x.rm):'—'}</td><td>${x?esc(x.val):`<span class="pl-s">Nobody yet — needs at least ${k==='rm'?C.min+' points':k==='call'?nf(C.minC)+' verified calls':nf(C.minS)+' net SIPs'}</span>`}</td><td class="pl-s">🎁 ${esc((x&&x.gift)||C.gift[k])}</td></tr>`; }).join('')}</tbody></table></div>`;
    const set=isAdm()?' <button class="pl-b" onclick="PLUS._cfgAsk()">⚙️ Change points</button><button class="pl-b" onclick="PLUS._tgAsk()">🎯 RM targets</button>':'';
    const btn=isAdm()&&!trial&&!live?(D?`<button class="pl-b" onclick="PLUS._awUndo()">↩️ Cancel this result</button>`:`<button class="btn btn-primary" style="margin-bottom:12px" onclick="PLUS._awAsk()">🎉 Declare winners</button>`):'';
    const K=PT.map(p=>[p[0],p[1]]).concat([['day','On time']]).filter(k=>wOn(C,k[0])), med=['🥇','🥈','🥉']; let rk=0; const P=cPend, R=P?L.slice().sort((a,b)=>a.bo-b.bo||b.tp-a.tp):L, noRj=isAdm()&&cM>='2027-01'&&!cRows.some(r=>nm1(r.name)==='RAJNI');
    const tip=(q,k)=>{ if(k==='day') return q.r.att?`${q.r.lt} late day(s)${q.r.lf?`, ${q.r.lf} free by the HR rule`:''}`:'No attendance'; const p=PT.find(x=>x[0]===k); return q.w[k]?`${q.bo&&k==='ok'?'Logged in the CRM, not checked with a recording: ':''}${p[3](p[2](q.r,P))} · target ${p[3](q.tg[k])}`:'Not this RM’s work — its points are shared over the other columns'; };
    const rows=R.map(q=>{ const ok=!P&&!q.no&&q.t>0, n=ok?rk++:-1, t=P?q.tp:q.t, d=q.tp-q.t; return `<tr class="w" style="${wc(colRm(q.r.name))}"><td style="width:54px;font-size:1rem">${ok?(med[n]||n+1):'—'}</td><td><b>${esc(q.r.name)}</b>${you(q.r)}</td><td style="min-width:150px"><span style="display:inline-block;width:82px;height:8px;border-radius:5px;background:rgba(15,31,61,.09);vertical-align:middle;overflow:hidden"><i style="display:block;height:100%;width:${Math.min(100,t)}%;background:var(--t);border-radius:5px"></i></span> <b style="font-size:1rem;color:var(--t);margin-left:6px">${one(t)}</b>${P&&Math.abs(d)>=.05?` <span style="color:#b45309;font-weight:600">(${d>0?'+':'−'}${one(Math.abs(d))} pending)</span>`:''}</td>${K.map(([k])=>{ const v=(P?q.pp:q.p)[k]; return `<td class="n" title="${esc(tip(q,k))}">${q.w[k]?`<span style="${v?(P&&Math.abs(v-q.p[k])>=.05?'color:#b45309;font-weight:700':'font-weight:600'):'color:#94a3b8'}">${one(v)}</span> <span class="pl-s">/${+one(q.w[k])}</span>${q.bo&&k==='ok'?'<div class="pl-s">📱 CRM log</div>':''}`:'<span class="pl-s">—</span>'}</td>`; }).join('')}<td>${q.no?`<span style="color:${q.bo?'#475569':'#b91c1c'};font-weight:600">${q.no}</span>`:q.t>0?'<span style="color:#047857;font-weight:600">✓ Eligible</span>':'<span class="pl-s">No points yet</span>'}</td></tr>`; }).join('');
    const sw=`<span class="pl-chips" style="display:inline-flex;margin:0 0 0 10px;padding:0;vertical-align:middle"><button class="pl-chip ${!P?'on':''}" style="${wc('mint')};padding:4px 12px" onclick="PLUS._pend(0)">Approved only</button><button class="pl-chip ${P?'on':''}" style="${wc('peach')};padding:4px 12px" onclick="PLUS._pend(1)">With pending</button></span>`;
    const few=!live&&cDays<15?`<div class="pl-note am">⚠️ PBX files are available for only <b>${cDays} day(s)</b> of ${mName(cM)}. Calls, Verified % and talk time are not complete, so please do not use this month’s result.</div>`:'';
    const nobr=C.w.br&&!cRows.some(r=>r.br)?`<div class="pl-note">ℹ️ Brokerage of ${mName(cM)} is not applied in the HR Portal yet, so that column is 0 for everyone.</div>`:'';
    const hist=Object.keys(A).sort().reverse().flatMap(m=>(A[m].w||[]).map(x=>`<tr class="w" style="${wc({rm:'lemon',call:'blue',sip:'mint'}[x.k])}"><td>${mName(m)}</td><td>${AWD[x.k][0]} ${AWD[x.k][1]}</td><td><b>${esc(x.rm)}</b></td><td>${esc(x.val)}</td><td>${esc(x.gift||'')}</td><td>${x.given?`<span style="color:#047857;font-weight:600">✅ Given ${fmtDate(x.given)}</span>${isAdm()?` <button class="pl-b" onclick="PLUS._awGive('${m}','${x.k}',0)">Undo</button>`:''}`:isAdm()?`<button class="pl-b" onclick="PLUS._awGive('${m}','${x.k}',1)">Mark as given</button>`:'<span class="pl-s">Gift pending</span>'}</td></tr>`)).join('');
    return win+btn+`<div class="pl-h">📊 Points table <small>Out of 100. Keep the mouse on any number to see the work and the target.</small>${sw}${set}</div>${P?'<div class="pl-note am">⏳ This shows what the points will be <b>if all pending entries are approved</b>. Winners are decided only on approved business.</div>':''}${few}${nobr}${noRj?'<div class="pl-note am">👤 <b>Rajni</b> is not in this table because there is no CRM login with the name Rajni. Add her in Users & Settings and ask her to log her calls from her own login.</div>':''}<div class="pl-wrap"><table class="pl-t"><thead><tr><th>Rank</th><th>RM</th><th>Total points</th>${K.map(k=>`<th class="n">${k[1]}</th>`).join('')}<th>RM of the Month</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${cDm.P||cDm.U||cDm.N?`<div class="pl-note am">📂 Demat of ${mName(cM)}: <b>${nf(cDm.A)} approved</b>${cDm.P?` · ${nf(cDm.P)} waiting for approval`:''}${cDm.U?` · ${nf(cDm.U)} not claimed by any RM`:''}${cDm.N?` · <b style="color:#b91c1c">${nf(cDm.N)} approved without an Opening RM — no one gets the point</b>`:''}. Points go to the Opening RM, only after approval. <button class="pl-b" onclick="showPage('eq-demat')">Open Demat page</button></div>`:''}
      <details class="pl-note" ${trial||live?'open':''}><summary style="cursor:pointer;font-weight:700">ℹ️ How points work</summary><div style="margin-top:7px;line-height:1.75">• Every RM has <b>their own target</b> for each work. Target reached = full points. Half of the target = half of the points. Nobody’s points go down because someone else did more.<br>• <b>Points — Equity + MF RM:</b> ${K.filter(k=>C.w[k[0]]>0).map(k=>`${k[1]} ${C.w[k[0]]}`).join(' · ')}.<br>• <b>Points — MF-only RM:</b> ${K.filter(k=>C.w2[k[0]]>0).map(k=>`${k[1]} ${C.w2[k[0]]}`).join(' · ')}.<br>${cM>='2027-01'?`• <b>Points — Back office (Anjali):</b> ${K.filter(k=>C.w3[k[0]]>0).map(k=>`${k[0]==='ok'?'Calls logged in the CRM':k[1]} ${C.w3[k[0]]}`).join(' · ')}. Brokerage is not counted. Her mobile is not recorded, so her calls cannot be verified and there is no talk time. The <b>calls she logs in the CRM</b> are counted (one client, one day = 1; “not connected” and “not received” are left out). She is not in RM of the Month or Calling Star, but can win SIP Star.<br>`:''}• Calls and talk time from the MF mobile (9204795300) count from <b>${mName(C.cf)}</b>. Each call is counted for <b>the person who logged it in the CRM</b> (Megha or Rajni), even if the client belongs to another RM.<br>• If a work is not counted for an RM (for example calls that are not in the PBX), it shows “—” and its points are shared over their other work, so everyone is out of 100.<br>• <b>MF net sales</b> = approved ${esc(C.types.join(', ')||'sales')} − approved redemption.${SALES().filter(t=>!C.types.includes(t)).length?` ${esc(SALES().filter(t=>!C.types.includes(t)).join(', '))} give no points.`:''} <b>Net SIPs</b> = approved new SIPs − approved SIP stops. Demat points go only to the <b>Opening RM</b>, not to the client’s RM. <b>Other products</b> = number of “Active” entries of this month in Other Products (insurance, FD, LAMF, LAS), for the RM in the entry. <b>Pending entries give no points until they are approved.</b><br>${wOn(C,'day')?`• <b>On time</b>: ${C.pen} point(s) cut for every late day. Late days that are free by the HR Portal’s late-fine rule are not cut.<br>`:''}• To be <b>RM of the Month</b>: at least <b>${C.min} points</b>${C.gate||C.gate2?` and Verified ${C.gate}%${C.gate2!==C.gate?` (MF-only RM ${C.gate2}%)`:''} or more`:''}${C.rep?', and not last month’s winner':''}. Calling Star needs ${nf(C.minC)} verified calls, SIP Star needs ${nf(C.minS)} net SIPs.<br>• One RM gets only one award in a month.</div><div class="pl-h">🎯 Targets of ${mName(cM)}</div><div class="pl-wrap"><table class="pl-t"><thead><tr><th>RM</th>${PT.filter(p=>wOn(C,p[0])).map(p=>`<th class="n">${p[1]}</th>`).join('')}</tr></thead><tbody>${cRows.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(r=>{ const t=tgOf(r.name,C), w=wOf(C,r.name,t); return `<tr class="w" style="${wc(colRm(r.name))}"><td><b>${esc(r.name)}</b></td>${PT.filter(p=>wOn(C,p[0])).map(p=>`<td class="n">${t[p[0]]&&w[p[0]]?p[3](t[p[0]]):'—'}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div></details>
      ${hist?`<div class="pl-h">🎁 Winners so far</div><div class="pl-wrap"><table class="pl-t"><thead><tr><th>Month</th><th>Award</th><th>Winner</th><th>Result</th><th>Gift</th><th>Status</th></tr></thead><tbody>${hist}</tbody></table></div>`:''}`;
  }
  const SALES=()=>RMSUM.SALES_TYPES;
  function drawScore(){
    const ty=cfgOf(cM).types; cRows.forEach(r=>{ r.sN=ty.reduce((t,k)=>t+((r.tyA||{})[k]||0),0)-r.rA; r.sNP=ty.reduce((t,k)=>t+((r.tyP||{})[k]||0),0)-r.rP; });
    const T=[['pts','🏆 Points & Winners','lemon'],['mf','💰 MF sales & Redemption','mint'],['sip','🔁 SIP & SIP stop','lav'],['calls','📞 Calls, Brokerage & Attendance','blue']];
    $('pl-ctabs').innerHTML=T.map(([k,n,c])=>`<button class="pl-chip ${cTab===k?'on':''}" style="${wc(c)}" onclick="PLUS._ct('${k}')">${n}</button>`).join('');
    const foot={mf:'Entries come from MF Transactions, by transaction date. MF sales = Lumpsum, Additional Buy, Switch, STP and SIP Bounce Buy. Declined entries are not counted.'+(SALES().some(t=>!ty.includes(t))?` “Net for points” leaves out ${SALES().filter(t=>!ty.includes(t)).join(' and ')}.`:''),sip:'Number of SIPs · monthly amount. SIP stop = “SIP Stop” entries in MF Transactions. Declined entries are not counted.',calls:'“—” means the data is not available: no PBX file, calls made from a mobile that is not in the PBX, or brokerage not applied yet.'};
    $('pl-cb').innerHTML=cTab==='pts'?ptsHtml():scTable(cTab)+`<p class="pl-s"><span style="color:#047857;font-weight:700">Green</span> = best in the column${cTab==='calls'?'':' · <span style="color:#b45309;font-weight:700">Orange</span> = waiting for approval'}. ${foot[cTab]} Click a heading to sort.</p>`;
  }
  // ⚙️ Admin ki setting
  const nextM=m=>dShift(m+'-28',7).slice(0,7);
  const cfgFor=()=>{ const A=doc('rm_awards',{}); let m=cM; while(A[m]) m=nextM(m); return m; };     // jo mahina khula hai wahi; declare ho chuka ho to uske baad wala
  let cScope='';                                   // 'one' = sirf yahi mahina · 'on' = yahan se aage bhi
  function scopeHtml(m,txt){
    const old=m<today().slice(0,7), dec=m!==cM; if(!cScope) cScope=old?'one':'on';
    const o=(v,t)=>`<label style="display:flex;gap:8px;align-items:center;margin-top:5px;cursor:pointer"><input type="radio" name="pl-scope" ${cScope===v?'checked':''} onchange="PLUS._scope('${v}')"> <span>${t}</span></label>`;
    return `<div class="pl-note">${txt||''}<b>Apply to:</b>${o('one',`Only <b>${mName(m)}</b>`)}${o('on',`<b>${mName(m)}</b> and all months after it`)}</div>${dec?`<div class="pl-note am">🔒 The result of ${mName(cM)} is already declared, so its points cannot change. To change them, first press “Cancel this result”.</div>`:''}`;
  }
  function cfgAsk(reset){
    if(!isAdm()) return; if(!reset) cScope=''; const m=cfgFor(), C=reset?CFG0:cfgOf(m), L=PT.map(p=>[p[0],p[1]]).concat([['day','On time (attendance)']]), box='width:84px;padding:7px 9px;border:1.5px solid #cbd5e1;border-radius:8px;text-align:right;font-weight:700', row='display:flex;justify-content:space-between;align-items:center;gap:12px;padding:6px 0;border-bottom:1px solid #eef2f7;font-size:.88rem';
    popup('⚙️ Points settings',`${scopeHtml(m)}
      <div class="pl-h" style="margin-top:0">Points for each work <small>Total must be 100. Put 0 to switch one off.</small></div>
      <div style="${row};font-weight:700;color:#475569"><span></span><span style="display:flex;gap:14px"><span style="width:96px;text-align:right">Equity + MF RM</span><span style="width:96px;text-align:right">MF-only RM</span><span style="width:96px;text-align:right">Back office</span></span></div>
      ${L.map(([k,n])=>`<div style="${row}"><span>${n}</span><span style="display:flex;gap:14px"><input type="number" class="pl-cw" data-k="${k}" min="0" max="100" step="1" value="${C.w[k]}" style="${box};width:96px" oninput="PLUS._cfgSum()">${k==='br'?'<span style="width:96px;text-align:right;color:#94a3b8;align-self:center">—</span>':`<input type="number" class="pl-cw2" data-k="${k}" min="0" max="100" step="1" value="${C.w2[k]}" style="${box};width:96px" oninput="PLUS._cfgSum()">`}${BIZ.includes(k)?'<span style="width:96px;text-align:right;color:#94a3b8;align-self:center">—</span>':`<input type="number" class="pl-cw3" data-k="${k}" min="0" max="100" step="1" value="${C.w3[k]}" style="${box};width:96px" oninput="PLUS._cfgSum()">`}</span></div>`).join('')}
      <div style="${row};font-weight:800;border:0"><span>Total</span><span style="display:flex;gap:14px"><span id="pl-csum" style="width:96px;text-align:right"></span><span id="pl-csum2" style="width:96px;text-align:right"></span><span id="pl-csum3" style="width:96px;text-align:right"></span></span></div>
      <p class="pl-s">MF-only RM = Megha, Rajni, and any RM whose brokerage target is 0. Back office = Anjali (from January 2027): her mobile is not recorded, so the calls she logs in the CRM are counted. <b>Other products</b> = number of Active entries in the Other Products page; give points in any column to use it. If an MF-only RM also opens demats, give points to Demat in that column. Before the month when MF mobile calls start (see Rules), MF-only call points are shared over MF sales and SIPs. Call and talk time <b>targets</b> are in 🎯 RM targets.</p>
      <div class="pl-h">Which MF sales give points?</div>${SALES().map(t=>`<label style="display:inline-flex;gap:6px;align-items:center;margin:0 14px 8px 0;font-size:.86rem"><input type="checkbox" class="pl-cty" value="${esc(t)}" ${C.types.includes(t)?'checked':''}> ${esc(t)}</label>`).join('')}
      <div class="pl-h">Rules</div><div style="${row}"><span>Lowest Verified % for RM of the Month <span class="pl-s">(0 = no limit)</span></span><span style="display:flex;gap:14px"><input type="number" id="pl-cgate" title="Equity + MF RM" min="0" max="100" value="${C.gate}" style="${box};width:96px"><input type="number" id="pl-cgate2" title="MF-only RM" min="0" max="100" value="${C.gate2}" style="${box};width:96px"></span></div>
      <label style="${row}"><span>Count MF mobile calls and talk time from</span><input type="month" id="pl-ccf" value="${C.cf}" style="${box};width:170px"></label>
      <label style="${row}"><span>Lowest points to win RM of the Month</span><input type="number" id="pl-cmin" min="0" max="100" value="${C.min}" style="${box}"></label>
      <label style="${row}"><span>Lowest verified calls for Calling Star</span><input type="number" id="pl-cminC" min="0" value="${C.minC}" style="${box}"></label>
      <label style="${row}"><span>Lowest net SIPs for SIP Star</span><input type="number" id="pl-cminS" min="0" value="${C.minS}" style="${box}"></label>
      <label style="${row}"><span>Points cut for each late day</span><input type="number" id="pl-cpen" min="0" max="20" step="0.5" value="${C.pen}" style="${box}"></label>
      <label style="${row};justify-content:flex-start"><input type="checkbox" id="pl-crep" ${C.rep?'checked':''}> Same person cannot be RM of the Month two months in a row</label>
      <div class="pl-h">Gifts</div>${Object.keys(AWD).map(k=>`<label style="${row}"><span style="white-space:nowrap">${AWD[k][0]} ${AWD[k][1]}</span><input id="pl-cg-${k}" data-no-uppercase="1" maxlength="80" value="${esc(C.gift[k])}" style="flex:1;max-width:290px;padding:7px 9px;border:1.5px solid #cbd5e1;border-radius:8px"></label>`).join('')}`,
      `<button class="btn btn-outline" style="margin-right:auto" onclick="PLUS._cfgAsk(1)">↺ Default</button><button class="btn btn-outline" onclick="closeModal('plPop')">Cancel</button><button class="btn btn-primary" id="pl-csave" onclick="PLUS._cfgSave()">💾 Save</button>`);
    cfgSum();
  }
  const cfgW=c=>{ const w={}; document.querySelectorAll(c||'.pl-cw').forEach(e=>w[e.dataset.k]=Math.max(0,Math.round(+e.value||0))); return w; }, tot=w=>Object.values(w).reduce((a,b)=>a+b,0);
  function cfgSum(){ const a=tot(cfgW()), b=tot(cfgW('.pl-cw2')), c=tot(cfgW('.pl-cw3')), show=(id,t)=>{ const e=$(id); e.textContent=t===100?'100 ✓':t+(t<100?' (add '+(100-t)+')':' (cut '+(t-100)+')'); e.style.color=t===100?'#047857':'#b91c1c'; }; show('pl-csum',a); show('pl-csum2',b); show('pl-csum3',c); const ok=a===100&&b===100&&c===100; $('pl-csave').disabled=!ok; $('pl-csave').style.opacity=ok?1:.5; }
  async function cfgSave(){
    if(!isAdm()) return; const w=cfgW(), w2={br:0,...cfgW('.pl-cw2')}, w3={...CFG0.w3,...cfgW('.pl-cw3')}, types=[...document.querySelectorAll('.pl-cty:checked')].map(e=>e.value), gate=Math.min(100,Math.max(0,+$('pl-cgate').value||0)), gate2=Math.min(100,Math.max(0,+$('pl-cgate2').value||0)), cf=/^\d{4}-\d{2}$/.test($('pl-ccf').value)?$('pl-ccf').value:CFG0.cf, pen=Math.max(0,+$('pl-cpen').value||0), N=(id,mx)=>Math.min(mx,Math.max(0,+$(id).value||0)), min=N('pl-cmin',100), minC=N('pl-cminC',1e5), minS=N('pl-cminS',1e4), rep=$('pl-crep').checked, gift={};
    if(tot(w)!==100||tot(w2)!==100||tot(w3)!==100){ toast('Total points must be 100','error'); return; } if(w.sN&&!types.length){ toast('Select at least one MF sales type','error'); return; }
    Object.keys(AWD).forEach(k=>gift[k]=$('pl-cg-'+k).value.trim()||CFG0.gift[k]);
    await cfgPut({w,w2,w3,types,gate,gate2,cf,pen,min,minC,minS,rep,gift});
  }
  async function cfgPut(ch){                       // poori setting likho (pichhli setting + jo badla), aage ke mahino ki purani setting hatao
    const m=cfgFor(), D=doc('rm_points_cfg',{}), A=doc('rm_awards',{}), nu={...cfgOf(m),...ch,by:CU.name,at:today()}, u={}, all=cScope==='on';
    // m se aage har mahina saaf-saaf likho: declare wale aur (sirf ek mahina chuna ho to) baaki sab waise ke waise rahen
    if(!D['2000-01']) u['2000-01']=cfgOf('2000-01');     // pehle ke mahine January ki setting se na badlein
    const end=nextM([m,today().slice(0,7)].concat(Object.keys(D),Object.keys(A)).sort().pop()); for(let x=m;x<=end;x=nextM(x)) u[x]=x===m||(all&&!A[x])?nu:cfgOf(x);
    try{ await mergeDoc('rm_points_cfg',u); await getDoc('rm_points_cfg',{},true); closeModal('plPop'); toast('✅ Saved — '+(all?mName(m)+' and after':'only '+mName(m)),'success'); if(curPage()==='scorecard') drawScore(); }catch(e){ toast('Could not save: '+(e.message||e),'error'); }
  }
  // 🎯 Har RM ka apna target
  function tgAsk(vals){
    if(!isAdm()) return; if(!vals) cScope=''; const m=cfgFor(), C=cfgOf(m), L=cRows.map(r=>r.name).sort();
    popup('🎯 RM targets',`${scopeHtml(m,'Targets are for the whole month. Reaching the target = full points. Put <b>0</b> if this work is not part of that RM’s job.<br>')}
      <div style="margin-bottom:10px"><button class="pl-b" id="pl-tsug" onclick="PLUS._tgSug()">✨ Suggest from each RM’s last 3 months</button> <span class="pl-s" id="pl-tst">Own average + 10%. You can change any number before saving.</span></div>
      <div class="pl-wrap" style="margin:0"><table class="pl-t"><thead><tr><th>RM</th>${PT.map(p=>`<th class="n">${p[1]} <span style="opacity:.7;font-weight:500">(${p[4]})</span></th>`).join('')}</tr></thead><tbody>${L.map(n=>{ const t=(vals&&vals[up(n)])||tgOf(n,C); return `<tr class="w" style="${wc(colRm(n))}"><td><b>${esc(n)}</b></td>${PT.map(p=>`<td class="n"><input type="number" class="pl-tg" data-r="${esc(up(n))}" data-k="${p[0]}" min="0" step="any" value="${t[p[0]]}" ${fix0(n,p[0])?'disabled title="Not this person’s work"':''} style="width:104px;padding:6px 8px;border:1.5px solid #cbd5e1;border-radius:8px;text-align:right;font-weight:600"></td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`,
      `<button class="btn btn-outline" style="margin-right:auto" onclick="PLUS._tgAsk(1)">↺ Default</button><button class="btn btn-outline" onclick="closeModal('plPop')">Cancel</button><button class="btn btn-primary" onclick="PLUS._tgSave()">💾 Save</button>`);
    $('plPop').querySelector('.modal').style.width='min(1020px,97vw)';
  }
  async function tgSave(){ if(!isAdm()) return; const tg={...cfgOf(cfgFor()).tg}; document.querySelectorAll('.pl-tg').forEach(e=>{ (tg[e.dataset.r]=tg[e.dataset.r]&&tg[e.dataset.r].__n?tg[e.dataset.r]:{__n:1})[e.dataset.k]=Math.max(0,+e.value||0); }); Object.values(tg).forEach(t=>delete t.__n); await cfgPut({tg}); }
  async function tgSug(){                          // pichhle 3 mahine ka apna ausat + 10%; bahut chhota target na ho isliye kam se kam shuruaati target ka aadha
    const b=$('pl-tsug'), st=$('pl-tst'); b.disabled=true;
    try{
      const m=cfgFor(), ty=cfgOf(m).types, ms=[1,2,3].map(i=>{ let x=m; for(let n=0;n<i;n++) x=dShift(x+'-01',-1).slice(0,7); return x; }).filter(x=>x<today().slice(0,7)&&x>='2026-06'), S={}, put=(n,k,x,v)=>{ n=up(n); const o=S[n]=S[n]||{}; (o[k]=o[k]||{})[x]=(o[k][x]||0)+v; };
      if(!ms.length) throw new Error('No earlier month to compare');
      st.textContent='⏳ Reading brokerage…'; await ready(); const d=await fdb.collection('hr_data').doc('mfsip_by_month').get(), B=(d.exists&&d.data()&&d.data().data)||{}; cRows.forEach(r=>ms.forEach(x=>{ const v=(B[x]||{})[r.hr]; if(v&&+v.brok) put(r.name,'br',x,+v.brok); }));
      getMfBizEntries().forEach(e=>{ const x=String(e.date||'').slice(0,7); if(e.status!=='Approved'||!ms.includes(x)) return; const n=rmOf(e.rm,'mf'), a=+e.amount||0; if(ty.includes(e.type)) put(n,'sN',x,a); else if(e.type==='Redemption') put(n,'sN',x,-a); else if(e.type==='SIP') put(n,'nNc',x,1); else if(e.type==='SIP Stop') put(n,'nNc',x,-1); });
      getEqDematEntries().forEach(e=>{ const x=String(e.date||'').slice(0,7); if(e.status==='Approved'&&ms.includes(x)) e.opening_rm&&put(rmOf(e.opening_rm,'eq'),'dm',x,1); });
      (await getDoc('other_products',[])||[]).forEach(e=>{ const x=String((e&&e.date)||'').slice(0,7); if(ms.includes(x)&&(e.status||'Active')==='Active'&&e.rm) put(rmOf(e.rm,'eq'),'op',x,1); });
      for(const x of ms){ st.textContent='⏳ Checking calls of '+mName(x)+'…'; try{ const q=await PBX.monthStats(x,null,true); if(q.days.length>=10||q.days.length&&x===ms[0]) Object.keys(q.by).forEach(n=>{ const c=q.by[n]; if(c.ok+c.fam) put(n,'ok',x,c.ok+c.fam); if(c.talk) put(n,'talk',x,c.talk/3600); }); }catch(e){ console.log('target calls err',x,e); } }
      const rd={br:5000,sN:25000,nNc:1,dm:1,op:1,ok:10,talk:1}, out={}; cRows.forEach(r=>{ const n=up(r.name), D=tgDef(r.name), o=S[n]||{}, t={}; PT.forEach(([k])=>{ if(!D[k]){ t[k]=0; return; } const have=Object.values(o[k]||{}), all=['sN','nNc','dm','op'].includes(k)?ms.length:have.length, avg=all?have.reduce((a,c)=>a+c,0)/all:0; t[k]=Math.ceil(Math.max(D[k]/2,avg*1.1)/rd[k]-1e-9)*rd[k]; if(!all) t[k]=D[k]; }); out[n]=t; });
      tgAsk(out); $('pl-tst').textContent='✅ Filled from '+ms.slice().reverse().map(mName).join(', ')+'. Please check, then Save.';
    }catch(e){ st.textContent='❌ '+(e.message||e); b.disabled=false; }
  }
  // Declare: sirf Admin, sirf mahina khatam hone ke baad
  function awAsk(){
    if(!isAdm()) return; if(cBad){ toast('Some data did not load. Please open the page again first.','error'); return; }
    const {W,C}=points(), warn=[], pn=cRows.reduce((t,r)=>t+r.sPc+r.rPc+r.nPc+r.xPc,0);
    if(!W.length){ toast('No winner can be found for this month','error'); return; }
    Object.keys(AWD).filter(k=>!W.some(x=>x.k===k)).forEach(k=>warn.push(`Nobody reached the minimum for ${AWD[k][1]}, so this award will not be given this month.`));
    if(!cRows.some(r=>r.br)) warn.push('Brokerage of this month is not applied in the HR Portal yet, so nobody has brokerage points.'); if(pn) warn.push(`${nf(pn)} MF / SIP entries are still pending. They give no points until you approve them.`);
    const gift=k=>C.gift[k];
    popup('🎉 Declare winners — '+mName(cM),`${warn.map(w=>`<div class="pl-note am">⚠️ ${w}</div>`).join('')}${W.map(x=>`<div style="margin-bottom:12px"><div style="font-weight:700;font-size:.92rem">${AWD[x.k][0]} ${AWD[x.k][1]}: ${esc(x.rm)} <span class="pl-s">(${esc(x.val)})</span></div><input id="pl-g-${x.k}" data-no-uppercase="1" maxlength="80" value="${esc(gift(x.k))}" style="width:100%;margin-top:5px;padding:9px;border:1.5px solid #cbd5e1;border-radius:9px"></div>`).join('')}<p class="pl-s">All RMs will see a congratulations message at their next login.</p>`,`<button class="btn btn-outline" onclick="closeModal('plPop')">Cancel</button><button class="btn btn-primary" onclick="PLUS._awDo()">🎉 Declare</button>`);
  }
  async function awSet(m,v,msg){ try{ await mergeDoc('rm_awards',{[m]:v}); await getDoc('rm_awards',{},true); toast(msg,'success'); if(curPage()==='scorecard') drawScore(); return true; }catch(e){ toast('Could not save: '+(e.message||e),'error'); } }
  async function awDo(){ if(!isAdm()) return; const w=points().W.map(x=>({...x,gift:String(($('pl-g-'+x.k)||{}).value||'').trim(),given:''})); closeModal('plPop'); await awSet(cM,{on:today(),by:CU.name,w},'🎉 Winners declared'); }
  async function awUndo(){ if(isAdm()&&confirm('Cancel the declared result of '+mName(cM)+'?')) await awSet(cM,DEL(),'Result cancelled'); }
  async function awGive(m,k,on){ const A=doc('rm_awards',{})[m]; if(!isAdm()||!A) return; await awSet(m,{w:A.w.map(x=>x.k===k?{...x,given:on?today():''}:x)},on?'✅ Marked as given':'Saved'); }
  async function awTell(n){                        // RM ko badhai — ek result ek hi baar
    if(isAdm()) return; const A=await getDoc('rm_awards',{}), m=Object.keys(A).sort().pop(), D=m&&A[m]; if(!D||dGap(D.on,today())>15) return;
    const k='dn_award_'+CU.id, v=m+'|'+D.on; try{ if(localStorage.getItem(k)===v) return; }catch(_){}
    if(document.querySelector('.modal-overlay.open')){ if((n||0)<60) setTimeout(()=>awTell((n||0)+1),5000); return; }
    try{ localStorage.setItem(k,v); }catch(_){}
    const mine=D.w.find(x=>up(x.rm)===up(CU.name));
    popup('🎉 Winners of '+mName(m),`${mine?`<div class="pl-note gr" style="font-size:.95rem">Congratulations ${esc(CU.name)}! You are the <b>${AWD[mine.k][1]}</b>. 🎁 ${esc(mine.gift)}</div>`:''}<table class="pl-t"><tbody>${D.w.map(x=>`<tr class="w" style="${wc({rm:'lemon',call:'blue',sip:'mint'}[x.k])}"><td>${AWD[x.k][0]} ${AWD[x.k][1]}</td><td><b>${esc(x.rm)}</b></td><td>${esc(x.val)}</td></tr>`).join('')}</tbody></table><p class="pl-s" style="margin-top:10px">A new month has started and everyone begins from zero. All the best! 💪</p>`,`<button class="btn btn-teal" onclick="closeModal('plPop');showPage('scorecard')">🏅 See scorecard</button>`);
  }
  function cx(){ if(!isAdm()||!cRows.length) return; const txt=h=>String(h).replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' '), {L}=points();
    const sh=(t,name)=>({name,title:name+' — '+cM,columns:[{header:'RM',width:14}].concat(COLS[t].map(c=>({header:((c[5]?c[5]+' ':'')+c[1]).replace(/[^\w %&]/g,'').trim(),width:17}))),rows:cRows.map(r=>[r.name].concat(COLS[t].map(c=>t!=='sip'&&typeof r[c[0]]==='number'&&!['talk','pct'].includes(c[0])&&!(['pr','lt','ab'].includes(c[0])&&!r.att)?Math.round(r[c[0]]):txt(c[3](r[c[0]],r)))))});
    dnXlsxBook('RM_Scorecard_'+cM+'.xlsx',[{name:'Points',title:'Points — '+cM,columns:[{header:'RM',width:14},{header:'Total',width:10},{header:'With pending',width:13}].concat(PT.map(p=>({header:p[1],width:16})),[{header:'On time',width:12},{header:'RM of the Month',width:28}]),rows:L.map(q=>[q.r.name,+one(q.t),+one(q.tp)].concat(PT.map(p=>p[0]).concat('day').map(k=>q.w[k]?`${one(q.p[k])} / ${+one(q.w[k])}`:'—'),[q.no||'Eligible']))},sh('mf','MF Sales and Redemption'),sh('sip','SIP and SIP Stop'),sh('calls','Calls and Attendance')]); }

  // ══ 1. 💾 ROZ KA BACKUP ═════════════════════════════════════════════════
  const BPART=900000, BLOGS=['activity_logs','call_logs','pbx_calls','trade_reco'];
  const WATCH={eq:'Equity clients',mf:'MF investors',biz:'MF transactions',dm:'Demat entries',leads:'Leads',op:'Other products',sem:'Seminars',bo:'Back office requests',att:'Attendance records'};
  const GROUPS={eq:['Equity clients','crm_data',/^eq_clients__s\d+$/],mf:['MF investors','crm_data',/^mf_clients__s\d+$/],biz:['MF transactions + Demat entries','crm_data',/^mf_business$/],leads:['Leads','crm_data',/^leads$/],op:['Other products','crm_data',/^other_products$/],sem:['Seminars','crm_data',/^seminars$/],bo:['Back office requests','crm_data',/^bo_(requests|types)$/],logs:['Call logs','crm_data',/^(call_logs|logarch_call_logs_.*)$/],fam:['Family groups','crm_data',/^family_groups$/],att:['HR attendance','hr_data',/^attendance$/],inc:['HR incentive + brokerage','hr_data',/^mfsip_by_month$/],sal:['HR salary data','hr_data',/^(salaries|salary_history|advances|payments_by_month|perf_incentive)$/]};
  // Ek collection ke docs — purane backup (bkp_*) kabhi nahi. full=false → 2 mahine se purane log chhodo
  async function readDocs(c,full){
    const C=fdb.collection(c); if(c!=='crm_data'){ const s=await C.get(); return s.docs.map(d=>[d.id,d.data()]); }
    const I=firebase.firestore.FieldPath.documentId(), rng=async(a,b)=>{ let q=C; if(a) q=q.where(I,'>=',a); if(b) q=q.where(I,'<',b); return (await q.get()).docs; };
    const jobs=[rng('','bkp_'),rng('bkp`','logarch_'),rng('logarch`','')];
    if(full) jobs.push(rng('logarch_','logarch`'));
    else { const t=today().slice(0,7), p=dShift(t+'-01',-1).slice(0,7); BLOGS.forEach(k=>{ jobs.push(rng('logarch_'+k+'_index','logarch_'+k+'_indey')); [t,p].forEach(m=>jobs.push(rng(`logarch_${k}_${m}`,`logarch_${k}_${m}\``))); }); }
    return [].concat(...await Promise.all(jobs)).map(d=>[d.id,d.data()]);
  }
  function countAll(D){ const c=D.crm_data||{}, h=D.hr_data||{}, n=k=>Array.isArray((c[k]||{}).data)?c[k].data.length:0, sh=k=>Object.keys(c).filter(x=>x.startsWith(k+'__s')).reduce((s,x)=>s+n(x),0), b=(c.mf_business||{}).data||{};
    return {eq:sh('eq_clients'),mf:sh('mf_clients'),biz:Array.isArray(b)?b.length:(b.entries||[]).length,dm:(b.eq_entries||[]).length,leads:n('leads'),op:n('other_products'),sem:n('seminars'),bo:n('bo_requests'),att:Object.values((h.attendance||{}).data||{}).reduce((s,a)=>s+(Array.isArray(a)?a.length:0),0)}; }
  const zip=async s=>new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const unzip=async u=>await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const idxRef=()=>col().doc('bkp_index'), partRef=(id,p)=>col().doc('bkp_'+id+'_p'+p);
  async function loadParts(e){ const S=await Promise.all(Array.from({length:e.parts},(_,i)=>partRef(e.id,i+1).get())), A=S.map((d,i)=>{ if(!d.exists) throw new Error('Part '+(i+1)+' of this backup is missing'); return d.data().z.toUint8Array(); });
    const u=new Uint8Array(A.reduce((s,a)=>s+a.length,0)); let o=0; A.forEach(a=>{ u.set(a,o); o+=a.length; }); return JSON.parse(await unzip(u)); }
  // Kaunse rakhne hain: naye 10 + naye 3 poore + sabse naya jisme data kam nahi hua tha
  function keepIds(L){ const S=L.slice().sort((a,b)=>b.at.localeCompare(a.at)), k=new Set(S.slice(0,10).map(e=>e.id)); S.filter(e=>e.full).slice(0,3).forEach(e=>k.add(e.id)); const g=S.find(e=>!(e.drop||[]).length); if(g) k.add(g.id); return k; }
  let bkIdx=null, bkRun=false, bkErr='';
  async function bkLoad(){ await ready(); const d=await idxRef().get(); return bkIdx=(d.exists&&d.data()&&d.data().data)||{list:[]}; }
  async function backupNow(kind){                  // kind: 'daily' | 'manual' | 'restore'
    if(!isAdm()||bkRun) return null; bkRun=true; let locked=false; const day=today();
    const say=t=>{ const e=$('pl-bst'); if(e) e.textContent=t; };
    try{
      await ready(); if(typeof CompressionStream==='undefined') throw new Error('This browser is too old for automatic backup. Please use the latest Chrome.');
      let go=true, prev=null;
      await fdb.runTransaction(async tx=>{ const d=await tx.get(idxRef()), X=(d.exists&&d.data()&&d.data().data)||{list:[]}; go=true; prev=X.list;
        if(kind==='daily' && X.list.some(e=>e.day===day)){ go=false; return; }
        if(X.lock && Date.now()-X.lock<8*60000){ go=false; return; }
        tx.set(idxRef(),{data:{...X,lock:Date.now()},updated:new Date().toISOString()}); });
      if(!go){ await bkLoad(); return null; } locked=true;
      say('⏳ Reading data…');
      const L=prev.slice().sort((a,b)=>b.at.localeCompare(a.at)), full=kind==='manual'||!L.some(e=>e.full && dGap(e.day,day)<7), data={}, skip=[];
      for(const c of ['crm_data','hr_data','shared_control']){ data[c]={}; (await readDocs(c,full)).forEach(([id,v])=>data[c][id]=v); }
      for(const c of ['seminar_feedback','app_settings'].concat(full?['trade_data']:[])){ try{ const o={}; (await readDocs(c,full)).forEach(([id,v])=>o[id]=v); data[c]=o; }catch(e){ skip.push(c); } }
      const docs=Object.values(data).reduce((s,o)=>s+Object.keys(o).length,0), counts=countAll(data), last=L[0];
      if(!counts.eq && !counts.mf) throw new Error('The server returned no clients, so nothing was saved');
      const drop=last?Object.keys(WATCH).filter(k=>(last.counts[k]||0)>=20 && counts[k]<last.counts[k]*0.7).map(k=>({k,from:last.counts[k],to:counts[k]})):[];
      const json=JSON.stringify({app:'DNInvest',type:'full_backup',version:1,created:new Date().toISOString(),by:CU.name,data}); say('⏳ Compressing…');
      const z=await zip(json), parts=Math.ceil(z.length/BPART), n=new Date(), id=day+'_'+pad(n.getHours())+pad(n.getMinutes())+pad(n.getSeconds());
      for(let p=1;p<=parts;p++){ say(`⏳ Saving part ${p} of ${parts}…`); await partRef(id,p).set({z:firebase.firestore.Blob.fromUint8Array(z.slice((p-1)*BPART,p*BPART)),id,part:p}); }
      const e={id,day,at:n.toISOString(),by:CU.name,kind,parts,docs,bytes:z.length,full,counts,drop,skip};
      say('⏳ Checking the copy…'); const back=await loadParts(e), bd=Object.values(back.data).reduce((s,o)=>s+Object.keys(o).length,0);
      if(bd!==docs) throw new Error('The saved copy did not match. Please try again.');
      let dead=[]; await fdb.runTransaction(async tx=>{ const d=await tx.get(idxRef()), X=(d.exists&&d.data()&&d.data().data)||{list:[]}, N=X.list.concat([e]), k=keepIds(N); dead=N.filter(x=>!k.has(x.id)); tx.set(idxRef(),{data:DB._clean({list:N.filter(x=>k.has(x.id)),lock:0,seen:drop.length?'':(X.seen||'')}),updated:new Date().toISOString()}); });
      locked=false;
      for(const x of dead) for(let p=1;p<=x.parts;p++) await partRef(x.id,p).delete().catch(()=>{});
      bkErr=''; await bkLoad(); say(''); return e;
    }catch(e){ bkErr=String(e.message||e); console.log('backup err',e); say('');
      if(locked) try{ await idxRef().set({data:{lock:0}},{merge:true}); }catch(_){}
      return null;
    }finally{ bkRun=false; banner(); if(curPage()==='rm-backup') renderBk(); }
  }
  let bkTry=0;
  async function bkTick(){
    if(!isAdm()||!DB._firstSyncDone||!window.fdb||bkRun) return;
    try{ if(!bkIdx||bkIdx._d!==today()){ await bkLoad(); bkIdx._d=today(); } }catch(e){ bkErr=String(e.message||e); banner(); return; }
    banner();
    if(!bkIdx.list.some(e=>e.day===today()) && Date.now()-bkTry>30*60000){ bkTry=Date.now(); const e=await backupNow('daily'); if(e&&!e.drop.length) toast('💾 Today’s backup is done','success'); if(bkIdx) bkIdx._d=today(); }
  }
  const last=()=>bkIdx&&bkIdx.list.slice().sort((a,b)=>b.at.localeCompare(a.at))[0];
  const tm=a=>new Date(a).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true});
  function banner(){
    const b=$('plBanner'); if(!b) return; if(!isAdm()||!bkIdx&&!bkErr){ b.innerHTML=''; return; } let h=''; const l=last();
    const dr=bkIdx&&bkIdx.list.filter(e=>(e.drop||[]).length).sort((a,b)=>b.at.localeCompare(a.at))[0];
    if(dr && bkIdx.seen!==dr.id) h+=`<div class="pl-note rd">🚨 <b>Data has become less since the previous backup:</b> ${dr.drop.map(d=>`${WATCH[d.k]} ${nf(d.from)} → ${nf(d.to)}`).join(' · ')} (checked ${tm(dr.at)}). If you did not delete it, open <b>Data Backup</b> and restore from an earlier date. <button class="pl-b" onclick="showPage('rm-backup')">💾 Open Data Backup</button><button class="pl-b" onclick="PLUS._seen('${dr.id}')">I know, hide this</button></div>`;
    if(bkErr) h+=`<div class="pl-note rd">❌ <b>Today’s automatic backup did not finish:</b> ${esc(bkErr)}${l?` Last good backup: ${tm(l.at)}.`:''} <button class="pl-b" onclick="PLUS._bk('daily')">🔄 Try again</button></div>`;
    b.innerHTML=h;
  }
  async function renderBk(load){
    const box=$('pl-bk'); if(!box||!isAdm()) return; if(load||!bkIdx){ box.innerHTML='<div class="pl-empty">⏳ Loading backups…</div>'; try{ await bkLoad(); bkIdx._d=today(); }catch(e){ box.innerHTML=`<div class="pl-note rd">Could not load backups: ${esc(e.message||e)}</div>`; return; } }
    const L=bkIdx.list.slice().sort((a,b)=>b.at.localeCompare(a.at)), K={daily:'Automatic',manual:'Manual',restore:'Before restore'}, ck=['eq','mf','biz','dm','leads'];
    box.innerHTML=`<div class="pl-h">🔁 Automatic daily backup <small>Runs by itself the first time Admin opens the CRM each day</small></div>
      <div class="pl-note">The last 10 backups are kept in your own Firebase. Once a week a copy with all the old call logs is made too. These copies are in the <b>same Firebase account</b>, so please still download a file to your computer once a month.</div>
      <div class="pl-bar"><button class="btn btn-primary" onclick="PLUS._bk('manual')" ${bkRun?'disabled':''}>💾 Back up now</button><span id="pl-bst" class="pl-s"></span></div>
      <div class="pl-wrap"><table class="pl-t"><thead><tr><th>Date</th><th>Type</th>${ck.map(k=>`<th class="n">${WATCH[k]}</th>`).join('')}<th class="n">Size</th><th></th></tr></thead><tbody>${L.map(e=>`<tr><td><b>${tm(e.at)}</b><div class="pl-s">${esc(e.by)}</div></td><td>${K[e.kind]||e.kind}${e.full?'<div class="pl-s">with all old logs</div>':''}</td>${ck.map(k=>{ const d=(e.drop||[]).some(x=>x.k===k); return `<td class="n" style="${d?'background:#fee2e2;color:#b91c1c;font-weight:800':''}">${nf(e.counts[k])}</td>`; }).join('')}<td class="n">${(e.bytes/1048576).toFixed(1)} MB</td><td style="white-space:nowrap"><button class="pl-b" onclick="PLUS._bdl('${e.id}')">⬇️ Download</button><button class="pl-b" onclick="PLUS._brs('${e.id}')">♻️ Restore one part</button></td></tr>`).join('')||'<tr><td colspan="9" class="pl-empty">No backup yet. The first one runs about a minute after login.</td></tr>'}</tbody></table></div>`;
  }
  const entry=id=>bkIdx.list.find(e=>e.id===id);
  async function bdl(id){ try{ toast('Preparing the file…','info'); const o=await loadParts(entry(id)), a=document.createElement('a'), u=URL.createObjectURL(new Blob([JSON.stringify(o)],{type:'application/json'})); a.href=u; a.download='DNInvest_Backup_'+id+'.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(u),4000); }catch(e){ toast('Could not download: '+(e.message||e),'error'); } }
  function brs(id){ const e=entry(id); popup('♻️ Restore one part',`<p style="font-size:.88rem;line-height:1.55;margin-bottom:10px">Backup of <b>${tm(e.at)}</b>. Choose what to bring back. Only that part changes; everything else stays as it is now.</p><select id="pl-rg" style="width:100%;padding:10px;border:1.5px solid #cbd5e1;border-radius:9px">${Object.entries(GROUPS).map(([k,g])=>`<option value="${k}">${g[0]}</option>`).join('')}</select><div class="pl-note rd" style="margin-top:12px">⚠️ Anything added to that part after ${tm(e.at)} will be lost. A fresh backup is taken first, so you can go back.</div><div id="pl-rs" class="pl-s"></div>`,`<button class="btn btn-outline" onclick="closeModal('plPop')">Cancel</button><button class="btn btn-primary" id="pl-rb" onclick="PLUS._brdo('${id}')">Restore</button>`); }
  async function brdo(id){
    const g=GROUPS[$('pl-rg').value]; if(!isAdm()||!g) return; if(up(prompt(`This will replace "${g[0]}" with the copy of ${tm(entry(id).at)}.\n\nType RESTORE to confirm:`))!=='RESTORE'){ toast('Restore cancelled'); return; }
    const s=t=>{ const e=$('pl-rs'); if(e) e.textContent=t; }; $('pl-rb').disabled=true;
    try{ s('⏳ Opening the backup…'); const o=await loadParts(entry(id)), D=o.data[g[1]]||{}, ids=Object.keys(D).filter(k=>g[2].test(k)); if(!ids.length) throw new Error('This part is not in the backup');
      s('⏳ Taking a fresh backup first…'); if(!await backupNow('restore')) throw new Error('The safety backup failed, so nothing was changed. '+bkErr);
      for(const k of ids){ s('⏳ Restoring '+k+'…'); await fdb.collection(g[1]).doc(k).set(D[k]); }
      s('✅ Done. Reloading…'); toast('✅ Restored: '+g[0],'success'); setTimeout(()=>location.reload(),1500);
    }catch(e){ s('❌ '+(e.message||e)); toast('Restore error: '+(e.message||e),'error'); const b=$('pl-rb'); if(b) b.disabled=false; } }

  // ══ Chalu karo ══════════════════════════════════════════════════════════
  function badges(){
    if(!CU||!canUse()) return; const set=(id,n,red)=>{ const e=$('nb-'+id); if(e){ e.textContent=n>999?'999+':n; e.style.display=n?'':'none'; } };
    try{ set('my-day',dayItems().filter(r=>!r.done).length); set('sip-alerts',sipEnding(60).L.filter(x=>!markOf(sipKey(x))).length+sipStopped().filter(x=>!markOf(sipKey(x))&&!x.fresh&&!x.doneEnd).length); }catch(e){ console.log('plus badge err',e); }
  }
  let who='';
  async function onLogin(){
    const ok=canUse(), segs=CU.segments||[], mf=isAdm()||segs.includes('mf');
    Object.keys(PAGES).forEach(id=>{ const n=$('nav-'+id); if(n) n.style.display=ok&&(id!=='sip-alerts'||mf)?'flex':'none'; });
    if(!ok) return;
    await Promise.all([getDoc('plus_marks',{}),getDoc('sip_closed',[]),getDoc('family_groups',{}),getDoc('buddy_cfg',BUDDY)]); badges();
    if(!isAdm()){ const k='dn_myday_'+CU.id; let seen=''; try{ seen=localStorage.getItem(k); }catch(_){}      // din ka pehla login → My Day
      if(seen!==today() && curPage()==='dashboard' && !document.querySelector('.modal-overlay.open')){ try{ localStorage.setItem(k,today()); }catch(_){} showPage('my-day'); } }
    const id=curPage(); if(PAGES[id]) PAGES[id].r();
    buddyTick(); setTimeout(bkTick,45000); setTimeout(()=>awTell(0),4000);
  }
  function tick(){
    if(typeof CU==='undefined'||!CU){ who=''; return; }
    if(!DB._firstSyncDone||who===CU.id) return; who=CU.id; onLogin();
  }
  build(); hook();
  setInterval(tick,1000); setInterval(()=>buddyTick(),60000); setInterval(bkTick,10*60000); setInterval(()=>{ if(document.visibilityState==='visible') badges(); },120000);
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible'&&curPage()==='my-day'&&CU) renderDay(); });
  // call log / client save ke baad My Day khud taaza ho
  if(typeof window.closeModal==='function'){ const cm=window.closeModal; window.closeModal=function(id){ const r=cm.apply(this,arguments); if(['clientModal','leadModal','callModal'].includes(id)) setTimeout(rerender,400); return r; }; }

  const deb=(f,t)=>{ let h; return v=>{ clearTimeout(h); h=setTimeout(()=>f(v),t); }; };
  return {readDocs,sipClosed,_mark:mark,_all:id=>{ lim[id]=1; rerender(); },
    _fq:deb(v=>{ fq=v; renderFam(); },250),_frm:v=>{ fRm=v; renderFam(); },_fo:(id,o)=>{ if(o===fOpen.has(id)) return; o?fOpen.add(id):fOpen.delete(id); if(o) renderFam(); },_famAdd:famAdd,_aq:deb(aq,200),_famDo:famDo,_famCut:famCut,_famName:famName,_famX:famX,
    _xt:t=>{ xTab=t; lim['cross-sell']=0; renderX(); },_xrm:v=>{ xRm=v; renderX(); },_xm:v=>{ xMin=+v; renderX(); },_xq:deb(v=>{ xq=v; renderX(); },250),_xx:xx,
    _st:t=>{ sTab=t; renderSip(); },_sd:v=>{ sDays=+v; renderSip(); },_srm:v=>{ sRm=v; renderSip(); },_sh:v=>{ sHid=v; renderSip(); },_sx:sx,
    _dt:t=>{ dTab=t; lim['my-day']=0; renderDay(); },_dr:v=>{ dRm=v; dTab=''; renderDay(); },
    _bs:(i,j,v)=>bE(C=>C.pairs[i][j]=v),_bo:v=>bE(C=>C.on=v),_bx:i=>bE(C=>C.pairs.splice(i,1)),_ba:()=>bE(C=>C.pairs.push(['',''])),_bsave:bsave,_buddyTick:buddyTick,
    _cm:v=>{ cM=v; renderScore(); },_cs:(t,k)=>{ cSort[t]=k; drawScore(); },_ct:k=>{ cTab=k; drawScore(); },_cx:cx,_scope:v=>{ cScope=v; },_cfgAsk:cfgAsk,_cfgSum:cfgSum,_cfgSave:cfgSave,_tgAsk:x=>tgAsk(x?Object.fromEntries(cRows.map(r=>[up(r.name),tgDef(r.name)])):null),_tgSave:tgSave,_tgSug:tgSug,_pend:x=>{ cPend=!!x; drawScore(); },_awAsk:awAsk,_awDo:awDo,_awUndo:awUndo,_awGive:awGive,
    _bk:async k=>{ bkErr=''; banner(); renderBk(); const e=await backupNow(k); toast(e?'💾 Backup is done':(bkErr?'Backup failed: '+bkErr:'A backup is already running or already done today'),e?'success':'error'); },_bdl:bdl,_brs:brs,_brdo:brdo,_bkTick:bkTick,
    _seen:async id=>{ try{ await idxRef().set({data:{seen:id}},{merge:true}); bkIdx.seen=id; banner(); }catch(e){ toast('Could not save','error'); } },
    _t:{cfg:cfgOf,people,families,dayItems,xAll,sipEnding,sipStopped,keepIds,get bk(){return bkIdx;}}};
})();
