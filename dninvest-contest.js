/* ═══════════════════════════════════════════════════════════════════════
   🏆 CONTEST / TARGET BUSINESS  (23-Dec-2026, Dilip)
   Target wale contest (Demat, SIP, Lumpsum, Bond, Other Products) jinka
   incentive normal incentive ke ALAWA cash me diya jata hai. Pehle se daali
   hui entry hi contest me jodi jaati hai (dobara entry nahi) — normal
   incentive aur HR Portal ko ye file chhooti tak nahi.

   Firestore: crm_data/contests → { data:[contest,...] }   (sirf Admin load karta hai)
     contest = { id,name,from,to,note,closed, pay_when:'always'|'target', bonus,
                 cats:{ demat:{mode:'fixed'|'pct',rate,unit:'count'|'amount',target}, ... },
                 items:[{src:'demat'|'mf'|'op', id, cash:null|₹, snap:{...}}],
                 payments:[{id,rm,amt,date,note,by}] }
   Amount / RM / status hamesha ASLI entry se live aate hain; snap sirf tab
   dikhane ke liye hai jab asli entry delete ho chuki ho.
   Cash sirf Approved entry par gina jata hai (normal incentive jaisa hi).
   ═══════════════════════════════════════════════════════════════════════ */
window.CONTEST = (function(){
  const KEY='contests';
  const CATS={
    demat:  {label:'Demat A/c',      icon:'📂', unit:'count',  mode:'fixed'},
    sip:    {label:'SIP',            icon:'🔁', unit:'amount', mode:'pct'},
    lumpsum:{label:'Lumpsum',        icon:'💰', unit:'amount', mode:'pct'},
    bond:   {label:'Bond',           icon:'🏦', unit:'amount', mode:'pct'},
    other:  {label:'Other Products', icon:'🎯', unit:'count',  mode:'fixed'}
  };
  const CK=Object.keys(CATS);
  const MF_CAT={'SIP':'sip','Lumpsum':'lumpsum','Additional Buy':'lumpsum','Bond Buy':'bond'};
  const $=id=>document.getElementById(id);
  const esc=s=>escapeHtml(String(s==null?'':s));
  const isAdmin=()=>!!(typeof CU!=='undefined' && CU && CU.role==='admin');
  const N=v=>Number(v)||0;
  const rs=n=>'₹'+(Math.round(N(n)*100)/100).toLocaleString('en-IN',{maximumFractionDigits:2});
  const rmKey=r=>String(r||'').trim().toUpperCase();
  let list=[], loaded=false, loading=null, curId='';

  // ── data ──
  async function load(force){
    if(!isAdmin()) return [];
    if(loaded && !force) return list;
    if(loading) return loading;
    loading=(async()=>{
      try{
        if(typeof fdb==='undefined') await window.waitForFdb(8000);
        const d=await fdb.collection('crm_data').doc(KEY).get();
        list=(d.exists && Array.isArray(d.data().data)) ? d.data().data : [];
        loaded=true; paintBtns();
      }finally{ loading=null; }
      return list;
    })();
    return loading;
  }
  // Transaction-safe: server ki latest copy par hi badlav; server confirm hone ke baad hi screen badalti hai
  async function mutate(fn){
    try{
      if(typeof fdb==='undefined') await window.waitForFdb(8000);
      const ref=fdb.collection('crm_data').doc(KEY); let out=null, res;
      await fdb.runTransaction(async tx=>{
        const doc=await tx.get(ref);
        const arr=(doc.exists && Array.isArray((doc.data()||{}).data)) ? JSON.parse(JSON.stringify(doc.data().data)) : [];
        out=null; res=fn(arr);
        if(res===false) return;
        out=arr; tx.set(ref,{data:DB._clean(arr), updated:new Date().toISOString()});
      });
      if(out){ list=out; loaded=true; paintBtns(); }
      return {ok:!!out, res};
    }catch(e){ console.log('contest save error',e); toast('⚠️ NOT saved — '+(e.message||'please check your internet and retry'),'error'); return {ok:false, err:true}; }
  }
  const mutC=(id,fn)=>mutate(a=>{ const c=a.find(x=>x.id===id); if(!c) return false; c.items=c.items||[]; c.payments=c.payments||[]; return fn(c); });

  // ── asli entries ──
  function catOf(src,e){ return src==='demat' ? 'demat' : src==='op' ? 'other' : (MF_CAT[e.type]||null); }
  function norm(src,e){
    if(src==='demat') return {src,id:e.id,cat:'demat',client:e.client_name||'',rm:(e.opening_rm||(e.auto?'':e.rm)||''),date:e.date||'',type:'Demat A/c'+(e.client_code?' · '+e.client_code:''),amount:0,status:e.status||'Pending'};
    if(src==='mf')    return {src,id:e.id,cat:catOf(src,e),client:e.client_name||'',rm:e.rm||'',date:e.date||'',type:(e.type||'')+(e.fund_name?' · '+e.fund_name:''),amount:N(e.amount),status:e.status||'Pending'};
    const t=(typeof OP_TYPES!=='undefined' && OP_TYPES[e.product_type])||{};
    return {src,id:e.id,cat:'other',client:e.client_name||'',rm:e.rm||'',date:e.date||'',type:(t.label||e.product_type||'')+(e.provider?' · '+e.provider:''),amount:N(e.amount),status:e.status==='Pending'?'Pending':'Approved'};
  }
  const raw=src=>src==='demat'?getEqDematEntries():src==='mf'?getMfBizEntries():getOpEntries();
  function index(){ const m=new Map(); ['demat','mf','op'].forEach(s=>raw(s).forEach(e=>m.set(s+'|'+e.id,e))); return m; }
  function find(src,id){ const e=raw(src).find(x=>x.id===id); return e?norm(src,e):null; }

  function autoCash(c,e){ const k=(c.cats||{})[e.cat]; if(!k) return 0; return k.mode==='pct' ? N(e.amount)*N(k.rate)/100 : N(k.rate); }

  // ── poora hisaab: har RM ka target, cash, diya hua, baaki ──
  function calc(c){
    const ix=index(), R=new Map();
    const row=rm=>{ const k=rmKey(rm)||'—'; if(!R.has(k)) R.set(k,{key:k,rm:String(rm||'').trim()||'—',ach:{},wait:{},earn:0,waitCash:0,paid:0,n:0}); return R.get(k); };
    const items=(c.items||[]).map(it=>{
      const e=ix.get(it.src+'|'+it.id);
      const x=e?norm(it.src,e):{...(it.snap||{}),src:it.src,id:it.id,status:'Deleted'};
      if(e && !x.rm) x.rm=(it.snap||{}).rm||'';           // Closed product me RM khaali ho jata hai
      x.manual=it.cash!=null; x.cash=x.manual?N(it.cash):autoCash(c,x);
      return x;
    });
    items.forEach(x=>{
      const r=row(x.rm); r.n++;
      const t=x.status==='Approved'?r.ach:x.status==='Pending'?r.wait:null; if(!t) return;
      const a=t[x.cat]=t[x.cat]||{count:0,amount:0}; a.count++; a.amount+=N(x.amount);
      if(t===r.ach) r.earn+=x.cash; else r.waitCash+=x.cash;
    });
    (c.payments||[]).forEach(p=>{ row(p.rm).paid+=N(p.amt); });
    const tg=CK.filter(k=>(c.cats||{})[k] && N(c.cats[k].target)>0);
    R.forEach(r=>{
      r.met = tg.length>0 && tg.every(k=>N((r.ach[k]||{})[c.cats[k].unit])>=N(c.cats[k].target));
      r.locked = c.pay_when==='target' && tg.length>0 && !r.met;
      r.bonus = r.met ? N(c.bonus) : 0;
      r.total = Math.round(((r.locked?0:r.earn)+r.bonus)*100)/100;
      r.bal = Math.round((r.total-r.paid)*100)/100;
    });
    return {items, rows:[...R.values()].sort((a,b)=>b.total-a.total||a.rm.localeCompare(b.rm)), tg};
  }

  // ── 🏆 button (Demat / MF Transactions / Other Products ki har line me) ──
  function inOf(src,id){ return list.filter(c=>(c.items||[]).some(i=>i.src===src && i.id===id)); }
  function btn(src,e){
    if(!isAdmin() || !catOf(src,e)) return '';
    if(!loaded && !loading) setTimeout(()=>load().catch(()=>{}),0);
    return `<button class="btn-icon ct-btn" data-ct="${src}|${esc(e.id)}" onclick="CONTEST.openAdd('${src}',['${esc(e.id)}'])" ${look(src,e.id)}>🏆</button>`;
  }
  function look(src,id){ const c=inOf(src,id); return c.length ? `title="In contest: ${esc(c.map(x=>x.name).join(', '))}" style="background:#fde68a;border-color:#f59e0b"` : `title="Add to contest / target business" style="opacity:.55"`; }
  function paintBtns(){
    document.querySelectorAll('.ct-btn').forEach(b=>{
      const p=b.dataset.ct.split('|'), c=inOf(p[0],p.slice(1).join('|'));
      b.style.cssText=c.length?'background:#fde68a;border-color:#f59e0b':'opacity:.55';
      b.title=c.length?'In contest: '+c.map(x=>x.name).join(', '):'Add to contest / target business';
    });
  }

  // ── modal helper ──
  function modal(title, body, foot, w){
    let m=$('contestModal');
    if(!m){ m=document.createElement('div'); m.id='contestModal'; m.className='modal-overlay'; document.body.appendChild(m); }
    m.innerHTML=`<div class="modal" style="width:min(${w||620}px,96vw)"><div class="modal-hdr"><h3>${title}</h3><button class="modal-close" onclick="closeModal('contestModal')">×</button></div>
      <div class="modal-body">${body}</div><div class="modal-footer">${foot}</div></div>`;
    m.classList.add('open');
  }
  const cancelBtn=`<button class="btn btn-outline" onclick="closeModal('contestModal')">Cancel</button>`;
  const live=()=>list.filter(c=>!c.closed);
  let busy=false;
  async function guard(fn){ if(busy) return; busy=true; try{ return await fn(); }finally{ busy=false; } }

  // ── entry → contest ──
  let addSel=null;
  async function openAdd(src,ids){
    if(!isAdmin()) return;
    try{ await load(); }catch(e){ toast('Could not load contests — '+e.message,'error'); return; }
    if(!live().length){ toast('Create a contest first, then add this entry','error'); openEdit(''); return; }
    addSel={src, es:ids.map(i=>find(src,i)).filter(e=>e&&e.cat)};
    if(!addSel.es.length){ toast('These entry types cannot be added to a contest (only SIP, Lumpsum, Additional Buy, Bond Buy)','error'); return; }
    const one=addSel.es.length===1?addSel.es[0]:null;
    // sahi contest pehle: jiski tareekh aur category dono match karein
    const fit=c=>(addSel.es.every(e=>(c.cats||{})[e.cat])?2:0)+(addSel.es.every(e=>(!c.from||e.date>=c.from)&&(!c.to||e.date<=c.to))?1:0);
    const L=live().slice().sort((a,b)=>fit(b)-fit(a));
    const pre=L.find(c=>c.id===curId && fit(c)===3)||L[0];
    const inn=one?inOf(src,one.id):[];
    modal('🏆 Add to Contest', `
      <div style="font-size:.84rem;margin-bottom:10px">${one?`<b>${esc(one.client)}</b> · ${esc(one.type)}${one.amount?' · <b>'+rs(one.amount)+'</b>':''}<br><span style="color:var(--gray)">RM: ${esc(one.rm||'—')} · ${fmtDate(one.date)} · ${esc(one.status)}</span>`:`<b>${addSel.es.length}</b> entries selected${ids.length>addSel.es.length?` <span style="color:var(--orange)">(${ids.length-addSel.es.length} skipped — type not allowed in contests)</span>`:''}`}</div>
      ${inn.length?`<div style="background:#fef3c7;border-radius:8px;padding:8px 10px;margin-bottom:10px;font-size:.8rem">Already in: ${inn.map(c=>`<b>${esc(c.name)}</b> <a href="#" style="color:var(--red);font-weight:700" onclick="event.preventDefault();CONTEST.removeItem('${esc(c.id)}','${src}','${esc(one.id)}',true)">✕ Remove</a>`).join(' · ')}</div>`:''}
      <div class="form-field"><label>Contest *</label><select id="ct_a_c" onchange="CONTEST._prev()">${L.map(c=>`<option value="${esc(c.id)}" ${c===pre?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
      ${one?`<div class="form-field" style="margin-top:8px"><label>Cash incentive ₹ (leave empty = contest rate)</label><input type="number" id="ct_a_cash" min="0" step="1" oninput="CONTEST._prev()"></div>`:''}
      <div id="ct_a_prev" style="margin-top:10px;font-size:.84rem"></div>`,
      cancelBtn+`<button class="btn btn-success" onclick="CONTEST.saveAdd()">🏆 Add</button>`,480);
    prev();
  }
  function prev(){
    const c=list.find(x=>x.id===$('ct_a_c').value), o=$('ct_a_prev'); if(!c||!o||!addSel) return;
    const man=$('ct_a_cash')&&$('ct_a_cash').value!=='' ? N($('ct_a_cash').value) : null;
    const noCat=addSel.es.filter(e=>!(c.cats||{})[e.cat]), out=addSel.es.filter(e=>(c.from&&e.date<c.from)||(c.to&&e.date>c.to)), pend=addSel.es.filter(e=>e.status!=='Approved');
    const cash=addSel.es.reduce((s,e)=>s+(man!=null?man:autoCash(c,e)),0);
    o.innerHTML=`Cash incentive: <b style="font-size:1rem;color:var(--green)">${rs(cash)}</b> <span style="color:var(--gray)">(extra — normal incentive does not change)</span>`
      +(noCat.length?`<div style="color:var(--red);margin-top:5px">⚠️ ${esc([...new Set(noCat.map(e=>CATS[e.cat].label))].join(', '))} is not part of this contest — rate is ₹0</div>`:'')
      +(out.length?`<div style="color:var(--orange);margin-top:5px">⚠️ ${out.length===1&&addSel.es.length===1?'Entry date is':out.length+' entries are'} outside the contest dates (${fmtDate(c.from)} – ${fmtDate(c.to)})</div>`:'')
      +(pend.length?`<div style="color:var(--gray);margin-top:5px">⏳ ${pend.length===1?(addSel.es.length===1?'This entry is':'1 entry is'):pend.length+' entries are'} not approved yet — cash counts after approval</div>`:'');
  }
  const snapOf=e=>({client:e.client,rm:e.rm,date:e.date,type:e.type,amount:e.amount,cat:e.cat});
  async function pushItems(cid, es, cash){
    let added=0;
    const r=await mutC(cid,c=>{ added=0; const has=new Set(c.items.map(i=>i.src+'|'+i.id));
      es.forEach(e=>{ if(has.has(e.src+'|'+e.id)) return; has.add(e.src+'|'+e.id); c.items.push({src:e.src,id:e.id,cash:cash==null?null:cash,snap:snapOf(e),by:CU.name,at:new Date().toISOString()}); added++; });
      return added?true:false; });
    return r.err ? -1 : added;
  }
  function saveAdd(){ return guard(async()=>{
    const cid=$('ct_a_c').value, v=$('ct_a_cash')?$('ct_a_cash').value:'', c=list.find(x=>x.id===cid);
    const oth=addSel.es.filter(e=>inOf(e.src,e.id).some(x=>x.id!==cid));
    if(oth.length && !confirm(`${oth.length===1?oth[0].client+' is':oth.length+' entries are'} already in another contest. Cash will be counted in both.\n\nAdd anyway?`)) return;
    const n=await pushItems(cid,addSel.es,v===''?null:Math.max(0,N(v))); if(n<0) return;
    if(!n){ toast('Already in this contest','error'); return; }
    toast(`🏆 ${n===1?'Entry':n+' entries'} added to ${c.name}`,'success'); closeModal('contestModal');
    if(typeof MFTBULK!=='undefined' && MFTBULK.sel && MFTBULK.sel.size) MFTBULK.clear();
    if(getCurrentPageId()==='contest') render(true);
  }); }
  async function removeItem(cid,src,id,fromModal){
    if(!confirm('Remove this entry from the contest?\n\nThe original entry and its normal incentive stay as they are.')) return;
    const r=await mutC(cid,c=>{ const n=c.items.length; c.items=c.items.filter(i=>!(i.src===src&&i.id===id)); return c.items.length!==n; });
    if(r.err) return; toast('Removed from contest','success');
    if(fromModal) closeModal('contestModal'); if(getCurrentPageId()==='contest') render(true);
  }
  async function editCash(cid,src,id){
    const c=list.find(x=>x.id===cid); if(!c) return;
    const x=calc(c).items.find(i=>i.src===src&&i.id===id); if(!x) return;
    const v=prompt(`Cash incentive for ${x.client} (₹)\nLeave empty to use the contest rate (${rs(autoCash(c,x))})`, x.manual?x.cash:''); if(v===null) return;
    if(v.trim()!=='' && (isNaN(+v)||+v<0)){ toast('Please enter a valid amount','error'); return; }
    const r=await mutC(cid,k=>{ const i=k.items.find(q=>q.src===src&&q.id===id); if(!i) return false; i.cash=v.trim()===''?null:+v; });
    if(!r.err){ toast('Cash incentive updated','success'); render(true); }
  }

  // ── contest banao / badlo ──
  function openEdit(id){
    if(!isAdmin()) return;
    const c=list.find(x=>x.id===id)||{cats:{},pay_when:'always'}, t=today();
    const last=new Date(+t.slice(0,4),+t.slice(5,7),0).getDate();
    modal(id?'✏️ Edit Contest':'🏆 New Contest', `
      <div class="form-field"><label>Contest name *</label><input type="text" id="ct_name" maxlength="80" placeholder="e.g. December Demat + SIP Contest" value="${esc(c.name||'')}"></div>
      <div class="form-row" style="margin-top:8px"><div class="form-field"><label>From *</label><input type="date" id="ct_from" value="${esc(c.from||t.slice(0,8)+'01')}"></div>
        <div class="form-field"><label>To *</label><input type="date" id="ct_to" value="${esc(c.to||t.slice(0,8)+String(last).padStart(2,'0'))}"></div></div>
      <div style="font-size:.78rem;font-weight:800;color:var(--teal);margin:10px 0 4px">Business in this contest — tick, then set the cash rate and target per RM</div>
      <div style="overflow-x:auto"><table id="ct_cats" style="font-size:.8rem;min-width:520px"><tbody>
      <tr style="color:var(--gray);font-weight:700"><td></td><td>Cash rate</td><td></td><td>Target per RM (0 = none)</td><td></td></tr>
      ${CK.map(k=>{ const d=CATS[k], v=(c.cats||{})[k], x=v||{mode:d.mode,unit:d.unit};
        const inp='padding:5px 7px;border:1px solid var(--border);border-radius:7px;font-size:.8rem;';
        return `<tr><td style="white-space:nowrap;padding:5px 4px"><label style="font-weight:700;cursor:pointer"><input type="checkbox" id="ct_on_${k}" ${v?'checked':''}> ${d.icon} ${d.label}</label></td>
          <td><input type="number" min="0" step="any" id="ct_rate_${k}" value="${x.rate||''}" placeholder="0" oninput="document.getElementById('ct_on_${k}').checked=true" style="${inp}width:80px"></td>
          <td><select id="ct_mode_${k}" style="${inp}"><option value="fixed" ${x.mode==='fixed'?'selected':''}>₹ per entry</option>${k==='demat'?'':`<option value="pct" ${x.mode==='pct'?'selected':''}>% of amount</option>`}</select></td>
          <td><input type="number" min="0" step="any" id="ct_tgt_${k}" value="${x.target||''}" placeholder="0" oninput="document.getElementById('ct_on_${k}').checked=true" style="${inp}width:110px"></td>
          <td><select id="ct_unit_${k}" style="${inp}"><option value="count" ${x.unit==='count'?'selected':''}>entries</option>${k==='demat'?'':`<option value="amount" ${x.unit==='amount'?'selected':''}>₹ amount</option>`}</select></td></tr>`; }).join('')}
      </tbody></table></div>
      <div class="form-row" style="margin-top:10px"><div class="form-field"><label>Give the cash rate</label><select id="ct_when"><option value="always">On every entry</option><option value="target" ${c.pay_when==='target'?'selected':''}>Only after the RM completes the target</option></select></div>
        <div class="form-field"><label>Extra bonus on completing target (₹ per RM)</label><input type="number" id="ct_bonus" min="0" step="1" placeholder="0" value="${c.bonus||''}"></div></div>
      <div class="form-field" style="margin-top:8px"><label>Note</label><input type="text" id="ct_note" maxlength="200" value="${esc(c.note||'')}"></div>`,
      (id?`<button class="btn btn-outline" style="color:var(--red);margin-right:auto" onclick="CONTEST.del('${esc(id)}')">🗑️ Delete</button>`:'')+cancelBtn+`<button class="btn btn-success" onclick="CONTEST.saveEdit('${esc(id||'')}')">Save</button>`,800);
  }
  function saveEdit(id){ return guard(async()=>{
    const v=k=>$(k).value.trim(), name=v('ct_name'), from=v('ct_from'), to=v('ct_to');
    if(!name){ toast('Please enter the contest name','error'); return; }
    if(!from||!to||from>to){ toast('Please check the From / To dates','error'); return; }
    const cats={}; CK.forEach(k=>{ if($('ct_on_'+k).checked) cats[k]={mode:v('ct_mode_'+k),rate:Math.max(0,N(v('ct_rate_'+k))),unit:v('ct_unit_'+k),target:Math.max(0,N(v('ct_tgt_'+k)))}; });
    if(!Object.keys(cats).length){ toast('Please tick at least one business type','error'); return; }
    const hasT=CK.some(k=>cats[k]&&cats[k].target>0), bonus=Math.max(0,N(v('ct_bonus'))), when=v('ct_when');
    if(!hasT && (when==='target'||bonus>0)){ toast('Please set a target for at least one business type','error'); return; }
    const o={name,from,to,cats,pay_when:when,bonus,note:v('ct_note')}, nid=id||uid();
    const r=await mutate(a=>{ if(id){ const c=a.find(x=>x.id===id); if(!c) return false; Object.assign(c,o); } else a.unshift({id:nid,...o,closed:false,items:[],payments:[],created_by:CU.name,created:today()}); });
    if(!r.ok){ if(!r.err) toast('This contest no longer exists','error'); return; }
    curId=nid; closeModal('contestModal'); toast('🏆 Contest saved','success');
    if(getCurrentPageId()==='contest') render(true); else showPage('contest');
  }); }
  async function del(id){
    const c=list.find(x=>x.id===id); if(!c) return;
    if(!confirm(`Delete contest "${c.name}"?\n\nIts ${(c.items||[]).length} added entries and ${(c.payments||[]).length} cash payment records will be deleted from the contest. This cannot be undone.\n(Original Demat / MF entries are not deleted.)`)) return;
    const r=await mutate(a=>{ const i=a.findIndex(x=>x.id===id); if(i<0) return false; a.splice(i,1); });
    if(!r.err){ curId=''; closeModal('contestModal'); toast('Contest deleted','success'); render(true); }
  }
  async function toggleClose(id){ const c=list.find(x=>x.id===id); if(!c) return;
    const r=await mutC(id,k=>{ k.closed=!c.closed; }); if(!r.err){ toast(c.closed?'Contest re-opened':'Contest closed','success'); render(true); } }

  // ── ➕ Add Business: contest ki tareekh ki entries me se tick karke jodo ──
  function openPick(cid){
    const c=list.find(x=>x.id===cid); if(!c) return;
    const has=new Set((c.items||[]).map(i=>i.src+'|'+i.id)), all=[];
    [['demat','demat'],['mf',null],['op','other']].forEach(([s])=>raw(s).forEach(e=>{ if(!catOf(s,e)) return; const x=norm(s,e);
      if((c.cats||{})[x.cat] && x.date>=c.from && x.date<=c.to && x.status!=='Declined' && !has.has(s+'|'+x.id)) all.push(x); }));
    all.sort((a,b)=>b.date.localeCompare(a.date)); pick={cid,all,sel:new Set()};
    const rms=[...new Set(all.map(x=>rmKey(x.rm)).filter(Boolean))].sort();
    const st='padding:6px 9px;border:1px solid var(--border);border-radius:8px;font-size:.8rem';
    modal('➕ Add Business — '+esc(c.name), `
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;align-items:center">
        <input id="ct_p_q" placeholder="🔍 Client..." oninput="CONTEST._pr()" style="${st};flex:1;min-width:130px">
        <select id="ct_p_cat" onchange="CONTEST._pr()" style="${st}"><option value="">All types</option>${CK.filter(k=>c.cats[k]).map(k=>`<option value="${k}">${CATS[k].label}</option>`).join('')}</select>
        <select id="ct_p_rm" onchange="CONTEST._pr()" style="${st}"><option value="">All RMs</option>${rms.map(r=>`<option>${esc(r)}</option>`).join('')}</select>
        <select id="ct_p_st" onchange="CONTEST._pr()" style="${st}"><option value="">Approved + Pending</option><option>Approved</option><option>Pending</option></select></div>
      <div style="font-size:.75rem;color:var(--gray);margin-bottom:6px">Entries dated ${fmtDate(c.from)} – ${fmtDate(c.to)} that are not in this contest yet</div>
      <div id="ct_p_list" style="max-height:48vh;overflow:auto;border:1px solid var(--border);border-radius:8px"></div>`,
      `<span id="ct_p_n" style="margin-right:auto;font-size:.82rem;font-weight:700"></span>`+cancelBtn+`<button class="btn btn-success" onclick="CONTEST.savePick()">🏆 Add Selected</button>`,860);
    pr();
  }
  let pick=null;
  function pvis(){ const q=$('ct_p_q').value.trim().toLowerCase(), k=$('ct_p_cat').value, r=$('ct_p_rm').value, s=$('ct_p_st').value;
    return pick.all.filter(x=>(!q||x.client.toLowerCase().includes(q))&&(!k||x.cat===k)&&(!r||rmKey(x.rm)===r)&&(!s||x.status===s)); }
  function pr(){
    const c=list.find(x=>x.id===pick.cid), v=pvis(), K=x=>x.src+'|'+x.id;
    $('ct_p_list').innerHTML=v.length?`<table><thead><tr><th style="width:34px"><input type="checkbox" id="ct_p_all" ${v.every(x=>pick.sel.has(K(x)))?'checked':''} onchange="CONTEST._pa(this.checked)"></th><th>Date</th><th>Client</th><th>RM</th><th>Business</th><th style="text-align:right">Amount</th><th style="text-align:right">Cash</th><th>Status</th></tr></thead><tbody>${
      v.map(x=>`<tr><td style="text-align:center"><input type="checkbox" ${pick.sel.has(K(x))?'checked':''} onchange="CONTEST._pt('${esc(K(x))}',this.checked)"></td><td style="white-space:nowrap">${fmtDate(x.date)}</td><td><b>${esc(x.client)}</b>${inOf(x.src,x.id).length?` <span title="Already in ${esc(inOf(x.src,x.id).map(z=>z.name).join(', '))}">🏆</span>`:''}</td><td>${esc(x.rm||'—')}</td><td>${CATS[x.cat].icon} ${esc(x.type)}</td><td style="text-align:right">${x.amount?rs(x.amount):'—'}</td><td style="text-align:right;font-weight:700">${rs(autoCash(c,x))}</td><td>${bizStatusBadge(x.status)}</td></tr>`).join('')}</tbody></table>`
      :'<div style="padding:26px;text-align:center;color:var(--gray)">No entries found for these dates and types</div>';
    pn();
  }
  function pn(){ const s=pick.all.filter(x=>pick.sel.has(x.src+'|'+x.id)), c=list.find(x=>x.id===pick.cid); $('ct_p_n').textContent=s.length?`${s.length} selected · Cash ${rs(s.reduce((t,x)=>t+autoCash(c,x),0))}`:''; }
  function savePick(){ return guard(async()=>{
    const es=pick.all.filter(x=>pick.sel.has(x.src+'|'+x.id)); if(!es.length){ toast('Please tick at least one entry','error'); return; }
    const oth=es.filter(e=>inOf(e.src,e.id).length);
    if(oth.length && !confirm(`${oth.length} of these are already in another contest. Cash will be counted in both.\n\nAdd anyway?`)) return;
    const n=await pushItems(pick.cid,es,null); if(n<0) return;
    closeModal('contestModal'); toast(`🏆 ${n} entries added`,'success'); render(true);
  }); }

  // ── 💵 cash diya ──
  function openPay(cid,key){
    const c=list.find(x=>x.id===cid); if(!c) return; const r=calc(c).rows.find(x=>x.key===key); if(!r) return;
    const ps=(c.payments||[]).filter(p=>(rmKey(p.rm)||'—')===key);
    modal('💵 Cash Paid — '+esc(r.rm), `
      <div style="font-size:.86rem;margin-bottom:10px">Total cash: <b>${rs(r.total)}</b> · Paid: <b style="color:var(--green)">${rs(r.paid)}</b> · Balance: <b style="color:${r.bal>0?'var(--red)':'var(--green)'}">${rs(r.bal)}</b></div>
      <div class="form-row"><div class="form-field"><label>Amount ₹ *</label><input type="number" id="ct_pay_amt" min="1" step="1" value="${r.bal>0?r.bal:''}"></div><div class="form-field"><label>Date *</label><input type="date" id="ct_pay_dt" value="${today()}"></div></div>
      <div class="form-field" style="margin-top:8px"><label>Note</label><input type="text" id="ct_pay_note" maxlength="120" placeholder="Optional"></div>
      ${ps.length?`<div style="margin-top:12px;font-size:.8rem"><b>Earlier payments</b>${ps.map(p=>`<div style="display:flex;gap:10px;padding:5px 0;border-bottom:1px solid var(--border)"><span>${fmtDate(p.date)}</span><b>${rs(p.amt)}</b><span style="color:var(--gray);flex:1">${esc(p.note||'')}</span><a href="#" style="color:var(--red)" title="Delete this payment" onclick="event.preventDefault();CONTEST.delPay('${esc(cid)}','${esc(p.id)}')">🗑️</a></div>`).join('')}</div>`:''}`,
      cancelBtn+`<button class="btn btn-success" onclick="CONTEST.savePay('${esc(cid)}')">💵 Save Payment</button>`,460);
    payRm=r.rm; payBal=r.bal;
  }
  let payRm='', payBal=0;
  function savePay(cid){ return guard(async()=>{
    const amt=N($('ct_pay_amt').value), date=$('ct_pay_dt').value, note=$('ct_pay_note').value.trim();
    if(amt<=0||!date){ toast('Please enter the amount and date','error'); return; }
    if(amt>payBal && !confirm(`${rs(amt)} is more than the balance (${rs(Math.max(0,payBal))}).\n\nSave anyway?`)) return;
    const r=await mutC(cid,c=>{ c.payments.push({id:uid(),rm:payRm,amt,date,note,by:CU.name,at:new Date().toISOString()}); });
    if(!r.err){ closeModal('contestModal'); toast(`💵 ${rs(amt)} paid to ${payRm} saved`,'success'); render(true); }
  }); }
  async function delPay(cid,pid){ if(!confirm('Delete this payment record?')) return;
    const r=await mutC(cid,c=>{ const n=c.payments.length; c.payments=c.payments.filter(p=>p.id!==pid); return c.payments.length!==n; });
    if(!r.err){ closeModal('contestModal'); toast('Payment record deleted','success'); render(true); } }

  // ── page ──
  let fRm='';
  const showAch=(a,u)=>u==='amount'?rs((a||{}).amount):String((a||{}).count||0);
  async function render(cached){
    const box=$('ct-body'); if(!box) return;
    if(!isAdmin()){ box.innerHTML='<div style="padding:30px;text-align:center;color:var(--gray)">Admin only</div>'; return; }
    if(!cached){
      if(!loaded) box.innerHTML='<div style="padding:30px;text-align:center;color:var(--gray)">Loading…</div>';
      try{ await load(true); if(!getOpEntries().length && typeof loadOpFromFirestore==='function'){ const d=await fdb.collection('crm_data').doc('other_products').get(); if(d.exists) DB.setLocal('other_products',d.data().data||[]); } }
      catch(e){ box.innerHTML=`<div style="padding:30px;text-align:center;color:var(--red)">Could not load — ${esc(e.message)}</div>`; return; }
    }
    if(!list.length){ box.innerHTML=`<div class="tbl-wrap" style="padding:40px;text-align:center;color:var(--gray)"><div style="font-size:2.4rem">🏆</div><b>No contest yet</b><div style="margin:6px 0 14px;font-size:.84rem">Create a contest, then add Demat, SIP, Lumpsum, Bond or Other Product entries to it.</div><button class="btn btn-primary" onclick="CONTEST.openEdit('')">+ New Contest</button></div>`; return; }
    const c=list.find(x=>x.id===curId)||live()[0]||list[0]; curId=c.id;
    const R=calc(c), sum=f=>R.rows.reduce((s,r)=>s+N(f(r)),0), cats=CK.filter(k=>(c.cats||{})[k]);
    if(fRm && !R.rows.some(r=>r.key===fRm)) fRm='';
    const chip=(n,l,col)=>`<div class="sq-stat-chip" style="--chip-accent:${col}"><div class="n" style="color:${col}">${n}</div><div class="l">${l}</div></div>`;
    const cell=(r,k)=>{ const q=c.cats[k], a=r.ach[k], w=r.wait[k], t=N(q.target), v=N((a||{})[q.unit]), p=t?Math.min(100,Math.round(v/t*100)):0;
      return `<td>${`<b>${showAch(a,q.unit)}</b>${t?` <span style="color:var(--gray)">/ ${q.unit==='amount'?rs(t):t}</span>`:q.unit==='amount'&&a?` <span style="color:var(--gray)">(${a.count})</span>`:''}`}${t?`<div style="height:5px;background:#e2e8f0;border-radius:4px;margin-top:3px;min-width:80px"><div style="height:5px;border-radius:4px;width:${p}%;background:${p>=100?'#16a34a':'#f59e0b'}"></div></div>`:''}${w?`<div style="font-size:.6rem;color:var(--orange)">+${showAch(w,q.unit)} pending</div>`:''}</td>`; };
    const its=R.items.filter(x=>!fRm||(rmKey(x.rm)||'—')===fRm).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
    box.innerHTML=`
      <div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:12px">${list.map(x=>`<button class="btn ${x.id===c.id?'btn-primary':'btn-outline'}" style="font-size:.76rem;padding:6px 13px;${x.closed&&x.id!==c.id?'opacity:.6':''}" onclick="CONTEST.sel('${esc(x.id)}')">${x.closed?'🔒':'🏆'} ${esc(x.name)}</button>`).join('')}</div>
      <div class="tbl-wrap" style="padding:12px 16px;margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
        <div><div style="font-weight:800;font-size:1rem">${esc(c.name)} ${c.closed?'<span class="badge b-closed">Closed</span>':''}</div>
          <div style="font-size:.76rem;color:var(--gray);margin-top:3px">${fmtDate(c.from)} – ${fmtDate(c.to)} · ${cats.map(k=>`${CATS[k].icon} ${CATS[k].label}: <b>${c.cats[k].mode==='pct'?N(c.cats[k].rate)+'%':rs(c.cats[k].rate)+' each'}</b>`).join(' · ')}${c.pay_when==='target'?' · <b style="color:var(--orange)">Cash only after target</b>':''}${N(c.bonus)?` · 🎯 Target bonus <b>${rs(c.bonus)}</b>`:''}${c.note?' · '+esc(c.note):''}</div></div>
        <div style="display:flex;gap:7px;flex-wrap:wrap">${c.closed?'':`<button class="btn btn-success" onclick="CONTEST.openPick('${esc(c.id)}')">➕ Add Business</button>`}<button class="btn btn-outline" onclick="CONTEST.openEdit('${esc(c.id)}')">✏️ Edit</button><button class="btn btn-outline" onclick="CONTEST.exportX('${esc(c.id)}')">⬇️ Export</button><button class="btn btn-outline" onclick="CONTEST.toggleClose('${esc(c.id)}')">${c.closed?'🔓 Re-open':'🔒 Close'}</button></div></div></div>
      <div class="sq-stat-strip" style="padding:0 0 12px">${chip(R.items.length,'Entries','#132039')}${chip(rs(sum(r=>r.total)),'Total cash','#0f7a45')}${chip(rs(sum(r=>r.paid)),'Paid','#0891b2')}${chip(rs(sum(r=>Math.max(0,r.bal))),'Balance to pay','#c0392b')}${chip(rs(sum(r=>r.waitCash)),'Waiting for approval','#c2600a')}${R.tg.length?chip(R.rows.filter(r=>r.met).length,'Target completed','#6d28d9'):''}</div>
      <div class="tbl-wrap" style="margin-bottom:14px"><div class="tbl-scroll"><table><thead><tr><th>RM</th>${cats.map(k=>`<th>${CATS[k].icon} ${CATS[k].label}</th>`).join('')}<th style="text-align:right">Cash on entries</th>${N(c.bonus)?'<th style="text-align:right">Target bonus</th>':''}<th style="text-align:right">Total cash</th><th style="text-align:right">Paid</th><th style="text-align:right">Balance</th><th></th></tr></thead><tbody>${
        R.rows.length?R.rows.map(r=>`<tr style="${fRm===r.key?'background:#e0f7fc':''}"><td><a href="#" style="font-weight:800;color:var(--teal)" title="Show only this RM's entries" onclick="event.preventDefault();CONTEST.rm(this.dataset.k)" data-k="${esc(r.key)}">${esc(r.rm)}</a>${r.met?' <span title="Target completed">🎯✅</span>':''}</td>${cats.map(k=>cell(r,k)).join('')}
          <td style="text-align:right">${r.locked?`<span style="color:var(--gray);text-decoration:line-through">${rs(r.earn)}</span><div style="font-size:.6rem;color:var(--orange)">target not complete</div>`:rs(r.earn)}</td>${N(c.bonus)?`<td style="text-align:right">${r.bonus?rs(r.bonus):'—'}</td>`:''}<td style="text-align:right;font-weight:800">${rs(r.total)}</td><td style="text-align:right;color:var(--green)">${rs(r.paid)}</td><td style="text-align:right;font-weight:800;color:${r.bal>0?'var(--red)':'var(--gray)'}">${r.bal<0?`${rs(-r.bal)} extra paid`:rs(r.bal)}</td>
          <td><button class="btn btn-outline" style="padding:3px 10px;font-size:.7rem" data-k="${esc(r.key)}" onclick="CONTEST.openPay('${esc(c.id)}',this.dataset.k)">💵 Pay</button></td></tr>`).join('')
        :`<tr><td colspan="${cats.length+7}" style="padding:24px;text-align:center;color:var(--gray)">No business added yet — click ➕ Add Business, or the 🏆 button on any Demat / MF entry</td></tr>`}</tbody></table></div></div>
      ${R.items.length?`<div style="font-weight:800;margin:4px 0 8px">📋 Entries (${its.length})${fRm?` <span style="font-size:.76rem;font-weight:600">RM: ${esc(fRm)} <a href="#" onclick="event.preventDefault();CONTEST.rm('')" style="color:var(--teal)">✕ show all</a></span>`:''}</div>
      <div class="tbl-wrap"><div class="tbl-scroll"><table><thead><tr><th>Date</th><th>Client</th><th>RM</th><th>Business</th><th style="text-align:right">Amount</th><th style="text-align:right">Cash incentive</th><th>Status</th><th></th></tr></thead><tbody>${its.map(x=>`<tr style="${x.status==='Deleted'||x.status==='Declined'?'opacity:.55':''}"><td style="white-space:nowrap">${fmtDate(x.date)}</td><td><b>${esc(x.client||'—')}</b></td><td>${esc(x.rm||'—')}</td><td>${(CATS[x.cat]||{}).icon||''} ${esc(x.type||'')}</td><td style="text-align:right">${x.amount?rs(x.amount):'—'}</td>
        <td style="text-align:right;font-weight:700">${rs(x.cash)}${x.manual?' <span style="font-size:.6rem;background:#fde68a;color:#92400e;border-radius:6px;padding:0 5px">manual</span>':''}</td><td>${x.status==='Deleted'?'<span class="badge b-closed" title="The original entry was deleted — not counted">Entry deleted</span>':bizStatusBadge(x.status)}</td>
        <td style="white-space:nowrap"><button class="btn-icon" title="Change cash incentive" onclick="CONTEST.editCash('${esc(c.id)}','${x.src}','${esc(x.id)}')">✏️</button> <button class="btn-icon" title="Remove from contest" style="color:var(--red)" onclick="CONTEST.removeItem('${esc(c.id)}','${x.src}','${esc(x.id)}')">✕</button></td></tr>`).join('')}</tbody></table></div></div>
      <div style="font-size:.74rem;color:var(--gray);margin-top:8px">Cash counts only for Approved entries. This is separate from the normal incentive — nothing here goes to the HR Portal or salary.</div>`:''}`;
  }
  function exportX(id){
    const c=list.find(x=>x.id===id); if(!c) return; const R=calc(c), cats=CK.filter(k=>(c.cats||{})[k]), S=f=>R.rows.reduce((s,r)=>s+N(f(r)),0);
    const head=c.name+' — '+fmtDate(c.from)+' to '+fmtDate(c.to);
    dnXlsxBook(`Contest_${c.name.replace(/[^A-Za-z0-9]+/g,'_')}_${today()}.xlsx`,[
      {name:'RM Summary',title:'🏆 '+head,columns:[{header:'RM',width:16},...cats.flatMap(k=>[{header:CATS[k].label+(c.cats[k].unit==='amount'?' ₹':''),num:true,width:15},...(N(c.cats[k].target)?[{header:CATS[k].label+' target',num:true,width:15}]:[])]),{header:'Target complete',width:14,align:'center'},{header:'Cash on entries',money:true,width:15},{header:'Target bonus',money:true,width:13},{header:'Total cash',money:true,width:13},{header:'Paid',money:true,width:12},{header:'Balance',money:true,width:12}],
        rows:R.rows.map(r=>[r.rm,...cats.flatMap(k=>[N((r.ach[k]||{})[c.cats[k].unit]),...(N(c.cats[k].target)?[N(c.cats[k].target)]:[])]),R.tg.length?(r.met?'Yes':'No'):'—',r.locked?0:r.earn,r.bonus,r.total,r.paid,r.bal]),
        totalRow:['TOTAL',...cats.flatMap(k=>[S(r=>(r.ach[k]||{})[c.cats[k].unit]),...(N(c.cats[k].target)?['']:[])]),'',S(r=>r.locked?0:r.earn),S(r=>r.bonus),S(r=>r.total),S(r=>r.paid),S(r=>r.bal)]},
      {name:'Entries',title:'Entries — '+head,columns:[{header:'Date',width:12},{header:'Client',width:28},{header:'RM',width:14},{header:'Type',width:15},{header:'Business',width:36},{header:'Amount',money:true,width:14},{header:'Cash incentive',money:true,width:14},{header:'Status',width:12,color:v=>dnStatusColor(v)}],
        rows:R.items.map(x=>[fmtDate(x.date),x.client,x.rm,(CATS[x.cat]||{}).label||'',x.type,x.amount||'',x.cash,x.status])},
      {name:'Cash Paid',title:'Cash paid — '+head,columns:[{header:'Date',width:12},{header:'RM',width:16},{header:'Amount',money:true,width:13},{header:'Note',width:30},{header:'Saved by',width:14}],
        rows:(c.payments||[]).slice().sort((a,b)=>a.date.localeCompare(b.date)).map(p=>[fmtDate(p.date),p.rm,p.amt,p.note||'',p.by||'']),totalRow:['TOTAL','',S(r=>r.paid),'','']}
    ]);
  }

  return { btn, render, openAdd, openEdit, openPick, openPay, saveAdd, saveEdit, savePick, savePay, delPay, removeItem, editCash, del, toggleClose, exportX,
    sel:id=>{ curId=id; fRm=''; render(true); }, rm:k=>{ fRm=fRm===k?'':k; render(true); },
    _prev:prev, _pr:pr, _pt:(k,on)=>{ on?pick.sel.add(k):pick.sel.delete(k); pn(); }, _pa:on=>{ pvis().forEach(x=>on?pick.sel.add(x.src+'|'+x.id):pick.sel.delete(x.src+'|'+x.id)); pr(); },
    _calc:id=>calc(list.find(x=>x.id===id)) };
})();
