/* ═══════════════════════════════════════════════════════════════════════
   🏆 CONTEST / TARGET BUSINESS  (23-Dec-2026, Dilip)
   Target wale contest (Demat, SIP, Lumpsum, Bond, Other Products) jinka
   incentive normal incentive ke ALAWA cash me diya jata hai. Pehle se daali
   hui entry hi contest me jodi jaati hai (dobara entry nahi) — normal
   incentive aur HR Portal ko ye file chhooti tak nahi.

   Firestore: crm_data/contests → { data:[contest,...] }   (sirf Admin load karta hai)
     contest = { id,name,from,to,note,closed,
                 cats:{ sip:{v:2, num, amt, amtB:'total'|'each', rule:'all'|'any',
                             rate, mode:'fixed'|'pct'|'total', when:'target'|'always'},
                        demat:{v:2, num, mg, mgB, br, brB, rule, rate, mode, when}, ... },
                 items:[{src:'demat'|'mf'|'op', id, cash:null|₹, mg:null|₹, br:null|₹, snap:{...}}],
                 payments:[{id,rm,amt,date,note,by}] }
   Amount / RM hamesha ASLI entry se live aate hain; snap sirf tab
   dikhane ke liye hai jab asli entry delete ho chuki ho.
   23-Dec-2026: har business (Demat / SIP / Lumpsum ...) ka target APNA alag —
   SIP poora ho to SIP ka cash milta hai, chahe Demat ka target baaki ho.
     total = RM ki sab entries ka jod · each = har entry me kam se kam itna
     (each se kam wali entry na ginti me aati hai, na cash me).
   Demat Margin = RMS risk file (Ac Balance + Stock Value), Brokerage = HR Portal
   ka client-wise mahine ka brokerage; dono ✏️ se haath se badle ja sakte hain.
   Contest ka approval ALAG hai (item.st = 'ok' | 'no' | khaali=Pending). Demat / MF
   page ke main approval ka contest se koi lena-dena nahi. Cash sirf contest me
   approve hui entry ka ginta hai.
   ═══════════════════════════════════════════════════════════════════════ */
window.CONTEST = (function(){
  const KEY='contests';
  const CATS={
    demat:  {label:'Demat A/c',      icon:'📂', unit:'count',  mode:'fixed'},
    sip:    {label:'SIP',            icon:'🔁', unit:'amount', mode:'fixed'},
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
  let list=[], loaded=false, loading=null, curId='', brok=null;
  const GOALS={demat:['num','mg','br'],sip:['num','amt'],lumpsum:['num','amt'],bond:['num','amt'],other:['num','amt']};
  const GL={num:'Number',amt:'Amount',mg:'Margin',br:'Brokerage'};
  // pehle version (unit + target, sabka ek saath pay_when) → naya format
  function catCfg(c,k){
    const v=(c.cats||{})[k]; if(!v) return null; if(v.v===2) return v;
    const o={v:2,rate:N(v.rate),mode:v.mode||'fixed',rule:'all',when:c.pay_when==='target'?'target':'always'};
    if(N(v.target)>0) o[v.unit==='amount'?'amt':'num']=N(v.target);
    return o;
  }
  const eachOf=(q,k)=>GOALS[k].filter(g=>g!=='num' && N(q[g])>0 && q[g+'B']==='each');
  const goalsOf=(q,k)=>GOALS[k].filter(g=>N(q[g])>0 && (g==='num' || q[g+'B']!=='each'));
  const hit=(q,arr,fn)=>!arr.length || (q.rule==='any'?arr.some(fn):arr.every(fn));
  const val=(x,g)=>g==='amt'?N(x.amount):N(x[g]);
  const usesBrok=c=>N((catCfg(c,'demat')||{}).br)>0, usesMg=c=>N((catCfg(c,'demat')||{}).mg)>0;
  const codeKey=v=>String(v||'').trim().toUpperCase();
  // HR Portal ka client-wise brokerage (sirf padha jata hai): code → {mahina: ₹}
  async function ensureBrok(){
    if(brok || !list.some(usesBrok)) return;
    try{
      const d=await fdb.collection('hr_data').doc('mfsip_by_month').get(), all=(d.exists&&d.data().data)||{}, m={};
      Object.keys(all).forEach(mon=>Object.values(all[mon]||{}).forEach(e=>((e&&e.broClientRows)||[]).forEach(r=>{ const k=codeKey(r.code); if(!k) return; m[k]=m[k]||{}; m[k][mon]=N(m[k][mon])+N(r.bro); })));
      brok=m;
    }catch(e){ toast('Client brokerage could not be loaded from the HR Portal — '+e.message,'error'); }
  }
  function autoMargin(code){ try{ const r=eqRiskFor(code); return r?Math.max(0,Math.round(N(r.ac_bal)+N(r.stk_val))):0; }catch(_){ return 0; } }
  function autoBrok(code,from,to){ const m=(brok||{})[codeKey(code)]; if(!m) return 0; let t=0; Object.keys(m).forEach(k=>{ if(k>=String(from||'').slice(0,7)&&k<=String(to||'9999').slice(0,7)) t+=m[k]; }); return Math.round(t*100)/100; }

  // ── data ──
  async function load(force){
    if(!isAdmin()) return [];
    if(loaded && !force) return list;
    if(force) brok=null;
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
    if(src==='demat') return {src,id:e.id,cat:'demat',client:e.client_name||'',rm:(e.opening_rm||(e.auto?'':e.rm)||''),date:e.date||'',type:'Demat A/c'+(e.client_code?' · '+e.client_code:''),code:e.client_code||'',amount:0,status:e.status||'Pending'};
    if(src==='mf')    return {src,id:e.id,cat:catOf(src,e),client:e.client_name||'',rm:e.rm||'',date:e.date||'',type:(e.type||'')+(e.fund_name?' · '+e.fund_name:''),amount:N(e.amount),status:e.status||'Pending'};
    const t=(typeof OP_TYPES!=='undefined' && OP_TYPES[e.product_type])||{};
    return {src,id:e.id,cat:'other',client:e.client_name||'',rm:e.rm||'',date:e.date||'',type:(t.label||e.product_type||'')+(e.provider?' · '+e.provider:''),amount:N(e.amount),status:e.status==='Pending'?'Pending':'Approved'};
  }
  const raw=src=>src==='demat'?getEqDematEntries():src==='mf'?getMfBizEntries():getOpEntries();
  function index(){ const m=new Map(); ['demat','mf','op'].forEach(s=>raw(s).forEach(e=>m.set(s+'|'+e.id,e))); return m; }
  function find(src,id){ const e=raw(src).find(x=>x.id===id); return e?norm(src,e):null; }

  // Demat ka margin / brokerage: haath ka likha > band karte waqt ka > apne-aap
  function fill(c,x,it){
    if(x.cat!=='demat') return x; it=it||{};
    x.mgM=it.mg!=null; x.brM=it.br!=null;
    x.mg=x.mgM?N(it.mg):it.mgF!=null?N(it.mgF):autoMargin(x.code);
    x.br=x.brM?N(it.br):autoBrok(x.code,x.date,c.to);
    return x;
  }
  const okMin=(c,x)=>{ const q=catCfg(c,x.cat); return !!q && hit(q,eachOf(q,x.cat),g=>val(x,g)>=N(q[g])); };
  // ek entry ka cash ("total" mode me entry par kuch nahi — target par ek saath)
  function autoCash(c,x){ const q=catCfg(c,x.cat); if(!q||q.mode==='total'||!okMin(c,x)) return 0; return q.mode==='pct' ? N(x.amount)*N(q.rate)/100 : N(q.rate); }

  // ── poora hisaab: har RM, har business ka target alag ──
  function calc(c){
    const ix=index(), R=new Map(), Z=()=>({num:0,amt:0,mg:0,br:0,cash:0,n:0});
    const cats=CK.filter(k=>(c.cats||{})[k]);
    const row=rm=>{ const k=rmKey(rm)||'—'; if(!R.has(k)) R.set(k,{key:k,rm:String(rm||'').trim()||'—',k:{},waitCash:0,paid:0,n:0}); return R.get(k); };
    const cell=(r,k)=>r.k[k]=r.k[k]||{a:Z(),w:Z()};
    const items=(c.items||[]).map(it=>{
      const e=ix.get(it.src+'|'+it.id);
      const x=e?norm(it.src,e):{...(it.snap||{}),src:it.src,id:it.id,status:'Deleted'};
      if(e && !x.rm) x.rm=(it.snap||{}).rm||'';           // Closed product me RM khaali ho jata hai
      x.main=x.status; if(e) x.status=it.st==='ok'?'Approved':it.st==='no'?'Declined':'Pending';   // contest ka apna status
      fill(c,x,it); x.low=!okMin(c,x);
      x.manual=it.cash!=null; x.cash=x.manual?N(it.cash):autoCash(c,x);
      return x;
    });
    items.forEach(x=>{
      const r=row(x.rm); r.n++; if(!x.cat||(x.status!=='Approved'&&x.status!=='Pending')) return;
      const t=cell(r,x.cat)[x.status==='Approved'?'a':'w']; t.n++; t.cash+=x.cash;
      if(!x.low){ t.num++; t.amt+=N(x.amount); t.mg+=N(x.mg); t.br+=N(x.br); }
      if(t===r.k[x.cat].w) r.waitCash+=x.cash;
    });
    (c.payments||[]).forEach(p=>{ row(p.rm).paid+=N(p.amt); });
    const tg=cats.filter(k=>goalsOf(catCfg(c,k),k).length);
    R.forEach(r=>{
      r.total=0; r.done=0;
      Object.keys(r.k).forEach(k=>{
        const q=catCfg(c,k), z=r.k[k], G=q?goalsOf(q,k):[];
        z.met=G.length>0 && hit(q,G,g=>z.a[g]>=N(q[g]));
        z.locked=G.length>0 && !z.met && (q.when!=='always');
        z.lump=z.met && q.mode==='total' ? N(q.rate) : 0;
        z.pay=(z.locked?0:z.a.cash)+z.lump; r.total+=z.pay; if(z.met) r.done++;
      });
      r.met=tg.length>0 && r.done===tg.length;
      r.bonus=r.met?N(c.bonus):0;                         // purane contest ka "extra bonus"
      r.total=Math.round((r.total+r.bonus)*100)/100;
      r.bal=Math.round((r.total-r.paid)*100)/100;
    });
    items.forEach(x=>{ const z=(R.get(rmKey(x.rm)||'—')||{k:{}}).k[x.cat]; x.locked=!!(z&&z.locked); });
    return {items, cats, rows:[...R.values()].sort((a,b)=>b.total-a.total||a.rm.localeCompare(b.rm)), tg};
  }
  const gv=(g,v)=>g==='num'?String(N(v)):rs(v);
  // "Target: 5 entries + ₹10,000 amount · ₹150 per entry" — ek line me niyam
  function ruleText(c,k){
    const q=catCfg(c,k), j=q.rule==='any'?' <i>or</i> ':' + ', E=eachOf(q,k), G=goalsOf(q,k), u=g=>g==='num'?'entries':GL[g].toLowerCase();
    const cash=q.mode==='total'?`${rs(q.rate)} total on completing`:q.mode==='pct'?`${N(q.rate)}% of amount`:`${rs(q.rate)} per entry`;
    return `${CATS[k].icon} <b>${CATS[k].label}</b>: ${G.length?'Target '+G.map(g=>`<b>${gv(g,q[g])}</b> ${u(g)}`).join(j)+' · ':''}${E.length?'Each entry min '+E.map(g=>`<b>${rs(q[g])}</b> ${u(g)}`).join(j)+' · ':''}<b style="color:var(--green)">${cash}</b>${G.length&&q.mode!=='total'&&q.when==='always'?' (even before target)':''}`;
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
    await ensureBrok();
    addSel={src, es:ids.map(i=>find(src,i)).filter(e=>e&&e.cat)};
    if(!addSel.es.length){ toast('These entry types cannot be added to a contest (only SIP, Lumpsum, Additional Buy, Bond Buy)','error'); return; }
    const one=addSel.es.length===1?addSel.es[0]:null;
    // sahi contest pehle: jiski tareekh aur category dono match karein
    const fit=c=>(addSel.es.every(e=>(c.cats||{})[e.cat])?2:0)+(addSel.es.every(e=>(!c.from||e.date>=c.from)&&(!c.to||e.date<=c.to))?1:0);
    const L=live().slice().sort((a,b)=>fit(b)-fit(a));
    const pre=L.find(c=>c.id===curId && fit(c)===3)||L[0];
    const inn=one?inOf(src,one.id):[];
    modal('🏆 Add to Contest', `
      <div style="font-size:.84rem;margin-bottom:10px">${one?`<b>${esc(one.client)}</b> · ${esc(one.type)}${one.amount?' · <b>'+rs(one.amount)+'</b>':''}<br><span style="color:var(--gray)">RM: ${esc(one.rm||'—')} · ${fmtDate(one.date)}${mainNo(one.status)}</span>`:`<b>${addSel.es.length}</b> entries selected${ids.length>addSel.es.length?` <span style="color:var(--orange)">(${ids.length-addSel.es.length} skipped — type not allowed in contests)</span>`:''}`}</div>
      ${inn.length?`<div style="background:#fef3c7;border-radius:8px;padding:8px 10px;margin-bottom:10px;font-size:.8rem">Already in: ${inn.map(c=>`<b>${esc(c.name)}</b> <a href="#" style="color:var(--red);font-weight:700" onclick="event.preventDefault();CONTEST.removeItem('${esc(c.id)}','${src}','${esc(one.id)}',true)">✕ Remove</a>`).join(' · ')}</div>`:''}
      <div class="form-field"><label>Contest *</label><select id="ct_a_c" onchange="CONTEST._prev()">${L.map(c=>`<option value="${esc(c.id)}" ${c===pre?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
      ${one?`<div class="form-field" style="margin-top:8px"><label>Cash incentive ₹ (leave empty = contest rate)</label><input type="number" id="ct_a_cash" min="0" step="1" oninput="CONTEST._prev()"></div>`:''}
      <div id="ct_a_prev" style="margin-top:10px;font-size:.84rem"></div>`,
      cancelBtn+`<button class="btn btn-outline" onclick="CONTEST.saveAdd()">🏆 Add as Pending</button><button class="btn btn-success" onclick="CONTEST.saveAdd(true)">✅ Add &amp; Approve</button>`,520);
    prev();
  }
  function prev(){
    const c=list.find(x=>x.id===$('ct_a_c').value), o=$('ct_a_prev'); if(!c||!o||!addSel) return;
    const man=$('ct_a_cash')&&$('ct_a_cash').value!=='' ? N($('ct_a_cash').value) : null;
    const noCat=addSel.es.filter(e=>!(c.cats||{})[e.cat]), out=addSel.es.filter(e=>(c.from&&e.date<c.from)||(c.to&&e.date>c.to));
    addSel.es.forEach(e=>fill(c,e));
    const cash=addSel.es.reduce((s,e)=>s+(man!=null?man:autoCash(c,e)),0), low=addSel.es.filter(e=>(c.cats||{})[e.cat]&&!okMin(c,e)), tot=[...new Set(addSel.es.map(e=>e.cat))].filter(k=>(catCfg(c,k)||{}).mode==='total');
    o.innerHTML=`Cash incentive: <b style="font-size:1rem;color:var(--green)">${rs(cash)}</b> <span style="color:var(--gray)">(extra — normal incentive does not change)</span>`
      +(noCat.length?`<div style="color:var(--red);margin-top:5px">⚠️ ${esc([...new Set(noCat.map(e=>CATS[e.cat].label))].join(', '))} is not part of this contest — rate is ₹0</div>`:'')
      +(tot.length&&man==null?`<div style="color:var(--gray);margin-top:5px">🎯 ${tot.map(k=>`${CATS[k].label}: ${rs(catCfg(c,k).rate)} total is given once the target is complete`).join(' · ')}</div>`:'')
      +(low.length?`<div style="color:var(--orange);margin-top:5px">⚠️ ${low.length===1&&addSel.es.length===1?'This entry is':low.length+' below'} ${low.length===1&&addSel.es.length===1?'below ':''}the minimum set for each entry — it will not count towards the target</div>`:'')
      +(out.length?`<div style="color:var(--orange);margin-top:5px">⚠️ ${out.length===1&&addSel.es.length===1?'Entry date is':out.length+' entries are'} outside the contest dates (${fmtDate(c.from)} – ${fmtDate(c.to)})</div>`:'')
      ;
  }
  const snapOf=e=>({client:e.client,rm:e.rm,date:e.date,type:e.type,amount:e.amount,cat:e.cat});
  // main page par Declined ho to sirf jaankari (hisaab par asar nahi)
  const mainNo=st=>st==='Declined'?' <span title="Declined on the Demat / MF page — only for information" style="font-size:.6rem;background:#fee2e2;color:#b91c1c;border-radius:6px;padding:0 5px">declined on main page</span>':'';
  // ── contest ka apna approval: ids = ['src|id',...], st = 'ok' | 'no' | null ──
  async function setSt(cid,keys,st){
    const K=new Set(keys); let n=0;
    const r=await mutC(cid,c=>{ n=0; c.items.forEach(i=>{ if(K.has(i.src+'|'+i.id)&&(i.st||null)!==st){ i.st=st; i.st_by=CU.name; i.st_at=new Date().toISOString(); n++; } }); return n>0; });
    if(r.err) return; if(n) toast(`${n===1?'Entry':n+' entries'} ${st==='ok'?'approved in contest':st==='no'?'declined in contest':'set to pending'}`,'success'); render(true);
  }
  function approveAll(cid){
    const c=list.find(x=>x.id===cid); if(!c) return;
    const L=calc(c).items.filter(x=>x.status==='Pending'&&(!fRm||(rmKey(x.rm)||'—')===fRm)); if(!L.length) return;
    if(!confirm(`Approve ${L.length} pending ${L.length===1?'entry':'entries'}${fRm?' of '+fRm:''} in "${c.name}"?\n\nOnly the contest approval changes — the Demat / MF page is not touched.`)) return;
    return setSt(cid,L.map(x=>x.src+'|'+x.id),'ok');
  }
  async function pushItems(cid, es, cash, ok){
    let added=0;
    const r=await mutC(cid,c=>{ added=0; const has=new Set(c.items.map(i=>i.src+'|'+i.id));
      es.forEach(e=>{ if(has.has(e.src+'|'+e.id)) return; has.add(e.src+'|'+e.id); c.items.push({src:e.src,id:e.id,cash:cash==null?null:cash,snap:snapOf(e),st:ok?'ok':null,by:CU.name,at:new Date().toISOString()}); added++; });
      return added?true:false; });
    return r.err ? -1 : added;
  }
  function saveAdd(ok){ return guard(async()=>{
    const cid=$('ct_a_c').value, v=$('ct_a_cash')?$('ct_a_cash').value:'', c=list.find(x=>x.id===cid);
    const oth=addSel.es.filter(e=>inOf(e.src,e.id).some(x=>x.id!==cid));
    if(oth.length && !confirm(`${oth.length===1?oth[0].client+' is':oth.length+' entries are'} already in another contest. Cash will be counted in both.\n\nAdd anyway?`)) return;
    const n=await pushItems(cid,addSel.es,v===''?null:Math.max(0,N(v)),ok); if(n<0) return;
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
  function editCash(cid,src,id){
    const c=list.find(x=>x.id===cid); if(!c) return;
    const x=calc(c).items.find(i=>i.src===src&&i.id===id); if(!x) return;
    const it=c.items.find(i=>i.src===src&&i.id===id), f=(k,l,v,ph)=>`<div class="form-field" style="margin-top:8px"><label>${l}</label><input type="number" min="0" step="any" id="ct_e_${k}" value="${v==null?'':v}" placeholder="${esc(ph)}"></div>`;
    modal('✏️ '+esc(x.client), `<div style="font-size:.8rem;color:var(--gray)">${esc(x.type)} · RM: ${esc(x.rm||'—')}<br>Leave a box empty to use the automatic value.</div>
      ${x.cat==='demat'?f('mg','Margin ₹',it.mg,`Auto: ${autoMargin(x.code)} (RMS risk file)`)+f('br','Brokerage ₹',it.br,usesBrok(c)?`Auto: ${autoBrok(x.code,x.date,c.to)} (HR Portal)`:'Not used in this contest'):''}
      ${f('cash','Cash incentive ₹',it.cash,`Auto: ${autoCash(c,x)} (contest rate)`)}`,
      cancelBtn+`<button class="btn btn-success" onclick="CONTEST.saveCash('${esc(cid)}','${src}','${esc(id)}')">Save</button>`,440);
  }
  function saveCash(cid,src,id){ return guard(async()=>{
    const v=k=>{ const e=$('ct_e_'+k); return !e?undefined:e.value.trim()===''?null:Math.max(0,N(e.value)); }, o={cash:v('cash'),mg:v('mg'),br:v('br')};
    const r=await mutC(cid,k=>{ const i=k.items.find(q=>q.src===src&&q.id===id); if(!i) return false; Object.keys(o).forEach(z=>{ if(o[z]!==undefined) i[z]=o[z]; }); });
    if(!r.err){ closeModal('contestModal'); toast('Entry updated','success'); render(true); }
  }); }

  // ── contest banao / badlo ──
  function openEdit(id){
    if(!isAdmin()) return;
    const c=list.find(x=>x.id===id)||{cats:{}}, t=today();
    const last=new Date(+t.slice(0,4),+t.slice(5,7),0).getDate();
    const st='padding:5px 7px;border:1px solid var(--border);border-radius:7px;font-size:.8rem;background:#fff;';
    const lb=(l,h)=>`<div><div style="font-size:.64rem;font-weight:700;color:var(--gray);margin-bottom:2px">${l}</div><div style="display:flex;gap:4px">${h}</div></div>`;
    const sel=(id,o,v,x)=>`<select id="${id}" ${x||''} style="${st}">${o.map(a=>`<option value="${a[0]}" ${a[0]===v?'selected':''}>${a[1]}</option>`).join('')}</select>`;
    const box=k=>{ const on=!!(c.cats||{})[k], q=catCfg(c,k)||{mode:CATS[k].mode,rule:'all',when:'target'};
      return `<div style="border:1px solid var(--border);border-radius:10px;margin-bottom:8px;overflow:hidden">
        <label style="display:block;padding:8px 12px;font-weight:800;font-size:.84rem;cursor:pointer;background:var(--bg)"><input type="checkbox" id="ct_on_${k}" ${on?'checked':''} onchange="CONTEST._tg('${k}')"> ${CATS[k].icon} ${CATS[k].label}</label>
        <div id="ct_box_${k}" style="padding:9px 12px;${on?'':'display:none'}">
          <div style="display:flex;flex-wrap:wrap;gap:10px 14px;align-items:flex-end"><b style="font-size:.74rem;color:var(--teal);width:52px;padding-bottom:7px">TARGET</b>
            ${GOALS[k].map(g=>lb(g==='num'?'Number of entries':GL[g]+' ₹',`<input type="number" min="0" step="any" id="ct_${g}_${k}" value="${N(q[g])||''}" placeholder="—" oninput="CONTEST._tg('${k}')" style="${st}width:${g==='num'?80:100}px">${g==='num'?'':sel(`ct_${g}B_${k}`,[['total','Total of all'],['each','In each entry']],q[g+'B']||'total',`onchange="CONTEST._tg('${k}')"`)}`)).join('')}
            <div id="ct_rw_${k}">${lb('If more than one is filled',sel('ct_rule_'+k,[['all','All needed'],['any','Any one is enough']],q.rule||'all'))}</div></div>
          <div style="display:flex;flex-wrap:wrap;gap:10px 14px;align-items:flex-end;margin-top:9px"><b style="font-size:.74rem;color:var(--green);width:52px;padding-bottom:7px">CASH</b>
            ${lb('Cash incentive',`<input type="number" min="0" step="any" id="ct_rate_${k}" value="${N(q.rate)||''}" placeholder="0" style="${st}width:80px">${sel('ct_mode_'+k,[['fixed','₹ per entry'],...(k==='demat'?[]:[['pct','% of amount']]),['total','₹ total (one time)']],q.mode,`onchange="CONTEST._tg('${k}')"`)}`)}
            <div id="ct_ww_${k}">${lb('When',sel('ct_when_'+k,[['target','After target is complete'],['always','Even before target']],q.when||'target'))}</div></div>
        </div></div>`; };
    modal(id?'✏️ Edit Contest':'🏆 New Contest', `
      <div class="form-field"><label>Contest name *</label><input type="text" id="ct_name" maxlength="80" placeholder="e.g. December Demat + SIP Contest" value="${esc(c.name||'')}"></div>
      <div class="form-row" style="margin-top:8px"><div class="form-field"><label>From *</label><input type="date" id="ct_from" value="${esc(c.from||t.slice(0,8)+'01')}"></div>
        <div class="form-field"><label>To *</label><input type="date" id="ct_to" value="${esc(c.to||t.slice(0,8)+String(last).padStart(2,'0'))}"></div></div>
      <div style="font-size:.78rem;font-weight:800;color:var(--teal);margin:10px 0 6px">Tick the business — each one has its own target (per RM) and its own cash. Leave a target box empty if not needed.</div>
      ${CK.map(box).join('')}
      ${N(c.bonus)?`<div class="form-field"><label>Extra bonus on completing all targets (₹ per RM)</label><input type="number" id="ct_bonus" min="0" value="${c.bonus}"></div>`:''}
      <div class="form-field" style="margin-top:8px"><label>Note</label><input type="text" id="ct_note" maxlength="200" value="${esc(c.note||'')}"></div>`,
      (id?`<button class="btn btn-outline" style="color:var(--red);margin-right:auto" onclick="CONTEST.del('${esc(id)}')">🗑️ Delete</button>`:'')+cancelBtn+`<button class="btn btn-success" onclick="CONTEST.saveEdit('${esc(id||'')}')">Save</button>`,860);
    CK.forEach(tgl);
  }
  function readCat(k){
    const v=x=>($(x+'_'+k)||{}).value, q={v:2,rate:Math.max(0,N(v('ct_rate'))),mode:v('ct_mode'),rule:v('ct_rule'),when:v('ct_when')};
    GOALS[k].forEach(g=>{ const n=Math.max(0,N(v('ct_'+g))); if(n){ q[g]=n; if(g!=='num') q[g+'B']=v('ct_'+g+'B'); } });
    return q;
  }
  // sirf zaroori box dikhao
  function tgl(k){
    $('ct_box_'+k).style.display=$('ct_on_'+k).checked?'':'none'; const q=readCat(k), G=goalsOf(q,k).length, E=eachOf(q,k).length;
    $('ct_rw_'+k).style.display=(G>1||E>1)?'':'none';
    $('ct_ww_'+k).style.display=(G&&q.mode!=='total')?'':'none';
  }
  function saveEdit(id){ return guard(async()=>{
    const v=k=>$(k).value.trim(), name=v('ct_name'), from=v('ct_from'), to=v('ct_to');
    if(!name){ toast('Please enter the contest name','error'); return; }
    if(!from||!to||from>to){ toast('Please check the From / To dates','error'); return; }
    const cats={}; CK.forEach(k=>{ if($('ct_on_'+k).checked) cats[k]=readCat(k); });
    if(!Object.keys(cats).length){ toast('Please tick at least one business type','error'); return; }
    const bad=CK.find(k=>cats[k]&&cats[k].mode==='total'&&!goalsOf(cats[k],k).length);
    if(bad){ toast(`${CATS[bad].label}: "₹ total" needs a target — enter the number, or an amount with "Total of all"`,'error'); return; }
    const zero=CK.filter(k=>cats[k]&&!cats[k].rate);
    if(zero.length && !confirm(`Cash incentive is ₹0 for: ${zero.map(k=>CATS[k].label).join(', ')}.\n\nSave anyway?`)) return;
    const o={name,from,to,cats,note:v('ct_note'),pay_when:null,bonus:$('ct_bonus')?Math.max(0,N(v('ct_bonus'))):0}, nid=id||uid();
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
    // Band karte waqt Demat ka margin yahin rok do — baad me RMS file badalne se hisaab na badle
    await ensureBrok(); const mg={}; if(!c.closed && usesMg(c)) calc(c).items.forEach(x=>{ if(x.cat==='demat'&&!x.mgM&&x.status!=='Deleted') mg[x.id]=x.mg; });
    const r=await mutC(id,k=>{ k.closed=!c.closed; k.items.forEach(i=>{ if(i.src!=='demat') return; if(!c.closed){ if(mg[i.id]!=null) i.mgF=mg[i.id]; } else i.mgF=null; }); }); if(!r.err){ toast(c.closed?'Contest re-opened':'Contest closed','success'); render(true); } }

  // ── ➕ Add Business: contest ki tareekh ki entries me se tick karke jodo ──
  async function openPick(cid){
    const c=list.find(x=>x.id===cid); if(!c) return; await ensureBrok();
    const has=new Set((c.items||[]).map(i=>i.src+'|'+i.id)), all=[];
    [['demat','demat'],['mf',null],['op','other']].forEach(([s])=>raw(s).forEach(e=>{ if(!catOf(s,e)) return; const x=fill(c,norm(s,e));
      if((c.cats||{})[x.cat] && x.date>=c.from && x.date<=c.to && !has.has(s+'|'+x.id)) all.push(x); }));
    all.sort((a,b)=>b.date.localeCompare(a.date)); pick={cid,all,sel:new Set()};
    const rms=[...new Set(all.map(x=>rmKey(x.rm)).filter(Boolean))].sort();
    const st='padding:6px 9px;border:1px solid var(--border);border-radius:8px;font-size:.8rem';
    modal('➕ Add Business — '+esc(c.name), `
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;align-items:center">
        <input id="ct_p_q" placeholder="🔍 Client..." oninput="CONTEST._pr()" style="${st};flex:1;min-width:130px">
        <select id="ct_p_cat" onchange="CONTEST._pr()" style="${st}"><option value="">All types</option>${CK.filter(k=>c.cats[k]).map(k=>`<option value="${k}">${CATS[k].label}</option>`).join('')}</select>
        <select id="ct_p_rm" onchange="CONTEST._pr()" style="${st}"><option value="">All RMs</option>${rms.map(r=>`<option>${esc(r)}</option>`).join('')}</select></div>
      <div style="font-size:.75rem;color:var(--gray);margin-bottom:6px">Entries dated ${fmtDate(c.from)} – ${fmtDate(c.to)} that are not in this contest yet</div>
      <div id="ct_p_list" style="max-height:48vh;overflow:auto;border:1px solid var(--border);border-radius:8px"></div>`,
      `<span id="ct_p_n" style="margin-right:auto;font-size:.82rem;font-weight:700"></span>`+cancelBtn+`<button class="btn btn-outline" onclick="CONTEST.savePick()">🏆 Add as Pending</button><button class="btn btn-success" onclick="CONTEST.savePick(true)">✅ Add &amp; Approve</button>`,860);
    pr();
  }
  let pick=null;
  function amtCell(c,x){
    if(x.cat!=='demat') return x.amount?rs(x.amount):'—';
    const p=[]; if(usesMg(c)||x.mgM) p.push('Margin '+rs(x.mg)); if(usesBrok(c)||x.brM) p.push('Brok. '+rs(x.br));
    return p.length?`<span style="font-size:.68rem">${p.join('<br>')}</span>`:'—';
  }
  function pvis(){ const q=$('ct_p_q').value.trim().toLowerCase(), k=$('ct_p_cat').value, r=$('ct_p_rm').value;
    return pick.all.filter(x=>(!q||x.client.toLowerCase().includes(q))&&(!k||x.cat===k)&&(!r||rmKey(x.rm)===r)); }
  function pr(){
    const c=list.find(x=>x.id===pick.cid), v=pvis(), K=x=>x.src+'|'+x.id;
    $('ct_p_list').innerHTML=v.length?`<table><thead><tr><th style="width:34px"><input type="checkbox" id="ct_p_all" ${v.every(x=>pick.sel.has(K(x)))?'checked':''} onchange="CONTEST._pa(this.checked)"></th><th>Date</th><th>Client</th><th>RM</th><th>Business</th><th style="text-align:right">Amount</th><th style="text-align:right">Cash</th></tr></thead><tbody>${
      v.map(x=>`<tr><td style="text-align:center"><input type="checkbox" ${pick.sel.has(K(x))?'checked':''} onchange="CONTEST._pt('${esc(K(x))}',this.checked)"></td><td style="white-space:nowrap">${fmtDate(x.date)}</td><td><b>${esc(x.client)}</b>${mainNo(x.status)}${inOf(x.src,x.id).length?` <span title="Already in ${esc(inOf(x.src,x.id).map(z=>z.name).join(', '))}">🏆</span>`:''}</td><td>${esc(x.rm||'—')}</td><td>${CATS[x.cat].icon} ${esc(x.type)}</td><td style="text-align:right">${amtCell(c,x)}</td><td style="text-align:right;font-weight:700">${okMin(c,x)?(catCfg(c,x.cat).mode==='total'?'—':rs(autoCash(c,x))):'<span title="Below the minimum set for each entry" style="color:var(--orange);font-size:.66rem">below min</span>'}</td></tr>`).join('')}</tbody></table>`
      :'<div style="padding:26px;text-align:center;color:var(--gray)">No entries found for these dates and types</div>';
    pn();
  }
  function pn(){ const s=pick.all.filter(x=>pick.sel.has(x.src+'|'+x.id)), c=list.find(x=>x.id===pick.cid); $('ct_p_n').textContent=s.length?`${s.length} selected · Cash ${rs(s.reduce((t,x)=>t+autoCash(c,x),0))}`:''; }
  function savePick(ok){ return guard(async()=>{
    const es=pick.all.filter(x=>pick.sel.has(x.src+'|'+x.id)); if(!es.length){ toast('Please tick at least one entry','error'); return; }
    const oth=es.filter(e=>inOf(e.src,e.id).length);
    if(oth.length && !confirm(`${oth.length} of these are already in another contest. Cash will be counted in both.\n\nAdd anyway?`)) return;
    const n=await pushItems(pick.cid,es,null,ok); if(n<0) return;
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
  async function render(cached){
    const box=$('ct-body'); if(!box) return;
    if(!isAdmin()){ box.innerHTML='<div style="padding:30px;text-align:center;color:var(--gray)">Admin only</div>'; return; }
    if(!cached){
      if(!loaded) box.innerHTML='<div style="padding:30px;text-align:center;color:var(--gray)">Loading…</div>';
      try{ await load(true); if(!getOpEntries().length && typeof loadOpFromFirestore==='function'){ const d=await fdb.collection('crm_data').doc('other_products').get(); if(d.exists) DB.setLocal('other_products',d.data().data||[]); } }
      catch(e){ box.innerHTML=`<div style="padding:30px;text-align:center;color:var(--red)">Could not load — ${esc(e.message)}</div>`; return; }
    }
    await ensureBrok();
    if(!list.length){ box.innerHTML=`<div class="tbl-wrap" style="padding:40px;text-align:center;color:var(--gray)"><div style="font-size:2.4rem">🏆</div><b>No contest yet</b><div style="margin:6px 0 14px;font-size:.84rem">Create a contest, then add Demat, SIP, Lumpsum, Bond or Other Product entries to it.</div><button class="btn btn-primary" onclick="CONTEST.openEdit('')">+ New Contest</button></div>`; return; }
    const c=list.find(x=>x.id===curId)||live()[0]||list[0]; curId=c.id;
    const R=calc(c), sum=f=>R.rows.reduce((s,r)=>s+N(f(r)),0), cats=R.cats;
    if(fRm && !R.rows.some(r=>r.key===fRm)) fRm='';
    const chip=(n,l,col)=>`<div class="sq-stat-chip" style="--chip-accent:${col}"><div class="n" style="color:${col}">${n}</div><div class="l">${l}</div></div>`;
    // har business ka apna khaana: target bar + us business ka cash
    const cell=(r,k)=>{ const q=catCfg(c,k), z=r.k[k]; if(!z) return '<td style="color:var(--gray)">—</td>';
      const G=goalsOf(q,k), info=GOALS[k].filter(g=>g==='num'||g==='amt'||N(q[g])>0);
      const bar=g=>{ const v=z.a[g], p=Math.min(100,Math.round(v/N(q[g])*100)); return `<div style="margin-bottom:3px"><b>${gv(g,v)}</b> <span style="color:var(--gray)">/ ${gv(g,q[g])}${g==='num'?'':' '+GL[g]}</span><div style="height:5px;background:#e2e8f0;border-radius:4px;margin-top:2px;min-width:90px"><div style="height:5px;border-radius:4px;width:${p}%;background:${p>=100?'#16a34a':'#f59e0b'}"></div></div></div>`; };
      const rest=info.filter(g=>!G.includes(g)&&(g==='num'||z.a[g]>0)).map(g=>g==='num'?`${z.a.num} entries`:`${rs(z.a[g])}${g==='amt'?'':' '+GL[g]}`).join(' · ');
      return `<td style="vertical-align:top">${G.map(bar).join('')}${rest?`<div style="${G.length?'font-size:.62rem;color:var(--gray)':'font-weight:700'}">${rest}</div>`:''}
        <div style="font-size:.7rem;margin-top:2px">${z.locked?`<span style="color:var(--gray)">${q.mode==='total'?'':`<s>${rs(z.a.cash)}</s> `}<span style="color:var(--orange)">target not complete</span></span>`:`${z.met?'🎯 ':''}Cash <b style="color:var(--green)">${rs(z.pay)}</b>`}</div>${z.w.n?`<div style="font-size:.6rem;color:var(--orange)">+${z.w.n} pending in contest</div>`:''}</td>`; };
    const its=R.items.filter(x=>!fRm||(rmKey(x.rm)||'—')===fRm).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
    box.innerHTML=`
      <div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:12px">${list.map(x=>`<button class="btn ${x.id===c.id?'btn-primary':'btn-outline'}" style="font-size:.76rem;padding:6px 13px;${x.closed&&x.id!==c.id?'opacity:.6':''}" onclick="CONTEST.sel('${esc(x.id)}')">${x.closed?'🔒':'🏆'} ${esc(x.name)}</button>`).join('')}</div>
      <div class="tbl-wrap" style="padding:12px 16px;margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
        <div><div style="font-weight:800;font-size:1rem">${esc(c.name)} ${c.closed?'<span class="badge b-closed">Closed</span>':''}</div>
          <div style="font-size:.76rem;color:var(--gray);margin-top:3px">${fmtDate(c.from)} – ${fmtDate(c.to)}${N(c.bonus)?` · 🎯 All-target bonus <b>${rs(c.bonus)}</b>`:''}${c.note?' · '+esc(c.note):''}${cats.map(k=>`<div style="margin-top:3px">${ruleText(c,k)}</div>`).join('')}</div></div>
        <div style="display:flex;gap:7px;flex-wrap:wrap">${c.closed?'':`<button class="btn btn-success" onclick="CONTEST.openPick('${esc(c.id)}')">➕ Add Business</button>`}<button class="btn btn-outline" onclick="CONTEST.openEdit('${esc(c.id)}')">✏️ Edit</button><button class="btn btn-outline" onclick="CONTEST.exportX('${esc(c.id)}')">⬇️ Export</button><button class="btn btn-outline" onclick="CONTEST.toggleClose('${esc(c.id)}')">${c.closed?'🔓 Re-open':'🔒 Close'}</button></div></div></div>
      <div class="sq-stat-strip" style="padding:0 0 12px">${chip(R.items.length,'Entries','#132039')}${chip(rs(sum(r=>r.total)),'Total cash','#0f7a45')}${chip(rs(sum(r=>r.paid)),'Paid','#0891b2')}${chip(rs(sum(r=>Math.max(0,r.bal))),'Balance to pay','#c0392b')}${chip(rs(sum(r=>r.waitCash)),'Pending in contest','#c2600a')}${R.tg.length?chip(sum(r=>r.done),'Targets completed','#6d28d9'):''}</div>
      <div class="tbl-wrap" style="margin-bottom:14px"><div class="tbl-scroll"><table><thead><tr><th>RM</th>${cats.map(k=>`<th>${CATS[k].icon} ${CATS[k].label}</th>`).join('')}${N(c.bonus)?'<th style="text-align:right">Target bonus</th>':''}<th style="text-align:right">Total cash</th><th style="text-align:right">Paid</th><th style="text-align:right">Balance</th><th></th></tr></thead><tbody>${
        R.rows.length?R.rows.map(r=>`<tr style="${fRm===r.key?'background:#e0f7fc':''}"><td><a href="#" style="font-weight:800;color:var(--teal)" title="Show only this RM's entries" onclick="event.preventDefault();CONTEST.rm(this.dataset.k)" data-k="${esc(r.key)}">${esc(r.rm)}</a>${r.met?' <span title="All targets completed">🎯✅</span>':''}</td>${cats.map(k=>cell(r,k)).join('')}
          ${N(c.bonus)?`<td style="text-align:right">${r.bonus?rs(r.bonus):'—'}</td>`:''}<td style="text-align:right;font-weight:800">${rs(r.total)}</td><td style="text-align:right;color:var(--green)">${rs(r.paid)}</td><td style="text-align:right;font-weight:800;color:${r.bal>0?'var(--red)':'var(--gray)'}">${r.bal<0?`${rs(-r.bal)} extra paid`:rs(r.bal)}</td>
          <td><button class="btn btn-outline" style="padding:3px 10px;font-size:.7rem" data-k="${esc(r.key)}" onclick="CONTEST.openPay('${esc(c.id)}',this.dataset.k)">💵 Pay</button></td></tr>`).join('')
        :`<tr><td colspan="${cats.length+7}" style="padding:24px;text-align:center;color:var(--gray)">No business added yet — click ➕ Add Business, or the 🏆 button on any Demat / MF entry</td></tr>`}</tbody></table></div></div>
      ${R.items.length?`<div style="font-weight:800;margin:4px 0 8px;display:flex;align-items:center;gap:10px;flex-wrap:wrap"><span>📋 Entries (${its.length})</span>${its.some(x=>x.status==='Pending')?`<button class="btn btn-success" style="padding:4px 12px;font-size:.74rem" onclick="CONTEST.approveAll('${esc(c.id)}')">✅ Approve all pending (${its.filter(x=>x.status==='Pending').length})</button>`:''}${fRm?` <span style="font-size:.76rem;font-weight:600">RM: ${esc(fRm)} <a href="#" onclick="event.preventDefault();CONTEST.rm('')" style="color:var(--teal)">✕ show all</a></span>`:''}</div>
      <div class="tbl-wrap"><div class="tbl-scroll"><table><thead><tr><th>Date</th><th>Client</th><th>RM</th><th>Business</th><th style="text-align:right">Amount</th><th style="text-align:right">Cash incentive</th><th>Contest status</th><th></th></tr></thead><tbody>${its.map(x=>`<tr style="${x.status==='Deleted'||x.status==='Declined'?'opacity:.55':''}"><td style="white-space:nowrap">${fmtDate(x.date)}</td><td><b>${esc(x.client||'—')}</b>${mainNo(x.main)}</td><td>${esc(x.rm||'—')}</td><td>${(CATS[x.cat]||{}).icon||''} ${esc(x.type||'')}</td><td style="text-align:right">${amtCell(c,x)}</td>
        <td style="text-align:right;font-weight:700">${x.low&&!x.manual?'<span title="Below the minimum set for each entry — not counted" style="color:var(--orange);font-size:.66rem">below min</span>':(catCfg(c,x.cat)||{}).mode==='total'&&!x.manual?'<span style="color:var(--gray);font-size:.66rem">in total</span>':x.locked&&x.status==='Approved'?`<span style="color:var(--gray)" title="Given after the target is complete">⏳ ${rs(x.cash)}</span>`:rs(x.cash)}${x.manual?' <span style="font-size:.6rem;background:#fde68a;color:#92400e;border-radius:6px;padding:0 5px">manual</span>':''}</td><td>${x.status==='Deleted'?'<span class="badge b-closed" title="The original entry was deleted — not counted">Entry deleted</span>':bizStatusBadge(x.status)}</td>
        <td style="white-space:nowrap">${x.status==='Deleted'?'':`${x.status!=='Approved'?`<button class="btn-icon" title="Approve in contest" onclick="CONTEST.setSt('${esc(c.id)}',['${x.src}|${esc(x.id)}'],'ok')">✅</button> `:''}${x.status!=='Declined'?`<button class="btn-icon" title="Decline in contest" onclick="CONTEST.setSt('${esc(c.id)}',['${x.src}|${esc(x.id)}'],'no')">❌</button> `:''}${x.status!=='Pending'?`<button class="btn-icon" title="Set back to pending" onclick="CONTEST.setSt('${esc(c.id)}',['${x.src}|${esc(x.id)}'],null)">↩️</button> `:''}`}<button class="btn-icon" title="Change cash incentive${x.cat==='demat'?' / margin / brokerage':''}" onclick="CONTEST.editCash('${esc(c.id)}','${x.src}','${esc(x.id)}')">✏️</button> <button class="btn-icon" title="Remove from contest" onclick="CONTEST.removeItem('${esc(c.id)}','${x.src}','${esc(x.id)}')">🗑️</button></td></tr>`).join('')}</tbody></table></div></div>
      <div style="font-size:.74rem;color:var(--gray);margin-top:8px">Cash counts only for entries approved here in the contest — the approval on the Demat / MF page does not matter. This is separate from the normal incentive — nothing here goes to the HR Portal or salary.${usesMg(c)?' Margin = Ac Balance + Stock Value from the latest RMS risk file (fixed when you close the contest).':''}${usesBrok(c)?' Brokerage = client brokerage uploaded in the HR Portal, from the opening month to the contest end month.':''}</div>`:''}`;
  }
  function exportX(id){
    const c=list.find(x=>x.id===id); if(!c) return; const R=calc(c), S=f=>R.rows.reduce((s,r)=>s+N(f(r)),0);
    const head=c.name+' — '+fmtDate(c.from)+' to '+fmtDate(c.to), cols=[], get=[], tot=[];
    const add=(col,f,t)=>{ cols.push(col); get.push(f); tot.push(t); };
    add({header:'RM',width:16},r=>r.rm,'TOTAL');
    R.cats.forEach(k=>{ const q=catCfg(c,k), G=goalsOf(q,k), A=(r,g)=>r.k[k]?r.k[k].a[g]:0;
      GOALS[k].filter(g=>g==='num'||g==='amt'||N(q[g])>0).forEach(g=>{ add({header:CATS[k].label+' '+GL[g],num:g==='num',money:g!=='num',width:15},r=>A(r,g),S(r=>A(r,g))); if(G.includes(g)) add({header:CATS[k].label+' target '+GL[g],num:g==='num',money:g!=='num',width:15},()=>N(q[g]),''); });
      if(G.length) add({header:CATS[k].label+' target complete',width:14,align:'center',color:v=>dnStatusColor(v)},r=>r.k[k]&&r.k[k].met?'Yes':'No','');
      add({header:CATS[k].label+' cash',money:true,width:13},r=>r.k[k]?r.k[k].pay:0,S(r=>r.k[k]?r.k[k].pay:0)); });
    if(N(c.bonus)) add({header:'Bonus',money:true,width:12},r=>r.bonus,S(r=>r.bonus));
    add({header:'Total cash',money:true,width:13},r=>r.total,S(r=>r.total)); add({header:'Paid',money:true,width:12},r=>r.paid,S(r=>r.paid)); add({header:'Balance',money:true,width:12},r=>r.bal,S(r=>r.bal));
    const note=x=>x.status!=='Approved'?'Not counted':x.low&&!x.manual?'Below minimum':x.locked?'Target not complete':(catCfg(c,x.cat)||{}).mode==='total'&&!x.manual?'In total':'Given';
    dnXlsxBook(`Contest_${c.name.replace(/[^A-Za-z0-9]+/g,'_')}_${today()}.xlsx`,[
      {name:'RM Summary',title:'🏆 '+head,headerHeight:34,columns:cols,rows:R.rows.map(r=>get.map(f=>f(r))),totalRow:tot},
      {name:'Entries',title:'Entries — '+head,columns:[{header:'Date',width:12},{header:'Client',width:28},{header:'RM',width:14},{header:'Type',width:15},{header:'Business',width:36},{header:'Amount',money:true,width:14},{header:'Margin',money:true,width:13},{header:'Brokerage',money:true,width:13},{header:'Cash incentive',money:true,width:14},{header:'Cash status',width:18},{header:'Contest status',width:14,color:v=>dnStatusColor(v)}],
        rows:R.items.map(x=>[fmtDate(x.date),x.client,x.rm,(CATS[x.cat]||{}).label||'',x.type,x.amount||'',x.cat==='demat'&&(usesMg(c)||x.mgM)?x.mg:'',x.cat==='demat'&&(usesBrok(c)||x.brM)?x.br:'',x.cash,note(x),x.status])},
      {name:'Cash Paid',title:'Cash paid — '+head,columns:[{header:'Date',width:12},{header:'RM',width:16},{header:'Amount',money:true,width:13},{header:'Note',width:30},{header:'Saved by',width:14}],
        rows:(c.payments||[]).slice().sort((a,b)=>a.date.localeCompare(b.date)).map(p=>[fmtDate(p.date),p.rm,p.amt,p.note||'',p.by||'']),totalRow:['TOTAL','',S(r=>r.paid),'','']}
    ]);
  }

  return { btn, render, openAdd, openEdit, openPick, openPay, saveAdd, saveEdit, savePick, savePay, delPay, removeItem, editCash, saveCash, setSt, approveAll, del, toggleClose, exportX,
    sel:id=>{ curId=id; fRm=''; render(true); }, rm:k=>{ fRm=fRm===k?'':k; render(true); },
    _tg:tgl, _prev:prev, _pr:pr, _pt:(k,on)=>{ on?pick.sel.add(k):pick.sel.delete(k); pn(); }, _pa:on=>{ pvis().forEach(x=>on?pick.sel.add(x.src+'|'+x.id):pick.sel.delete(x.src+'|'+x.id)); pr(); },
    _calc:id=>calc(list.find(x=>x.id===id)) };
})();
