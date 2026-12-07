'use client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { rand, shortDate, nextQuarterly } from '@/lib/format';
import DashboardSkeleton from '@/components/Skeleton';
import CountUp from '@/components/CountUp';

// Payfast card-update base. The exact URL isn't published, so this is configurable
// and must be verified in sandbox before relying on it.
const CARD_BASE = process.env.NEXT_PUBLIC_PAYFAST_CARD_UPDATE_BASE || 'https://payment.payfast.io/eng/recurring/update';

function Donut({ club, lunch }) {
  const total = club + lunch; const R=52, C=2*Math.PI*R, sw=18;
  const seg=(val,off,color)=> total? <circle cx="70" cy="70" r={R} fill="none" stroke={color} strokeWidth={sw} strokeDasharray={`${val/total*C} ${C-val/total*C}`} strokeDashoffset={-off/total*C} transform="rotate(-90 70 70)"/> : null;
  return (
    <div style={{display:'flex',alignItems:'center',gap:20,flexWrap:'wrap'}}>
      <svg width="140" height="140" viewBox="0 0 140 140">
        <circle cx="70" cy="70" r={R} fill="none" stroke="#ececec" strokeWidth={sw}/>
        {seg(club,0,'#1a1a1a')}{seg(lunch,club,'#952B2A')}
        <text x="70" y="68" textAnchor="middle" fontSize="26" fontWeight="700" fill="#141414" fontFamily="Work Sans, sans-serif" letterSpacing="-0.5">{total}</text>
        <text x="70" y="86" textAnchor="middle" fontSize="11" fill="#6c6c6c">active</text>
      </svg>
      <div style={{display:'flex',flexDirection:'column',gap:12,minWidth:170}}>
        <div style={{display:'flex',alignItems:'center',gap:10,fontSize:14}}><span style={{width:11,height:11,borderRadius:3,background:'#1a1a1a'}}/><span style={{color:'var(--muted)'}}>The Club</span><b style={{marginLeft:'auto'}}>{club}</b><span className="sub" style={{width:40,textAlign:'right'}}>{total?Math.round(club/total*100):0}%</span></div>
        <div style={{display:'flex',alignItems:'center',gap:10,fontSize:14}}><span style={{width:11,height:11,borderRadius:3,background:'#952B2A'}}/><span style={{color:'var(--muted)'}}>Club + Lunch</span><b style={{marginLeft:'auto'}}>{lunch}</b><span className="sub" style={{width:40,textAlign:'right'}}>{total?Math.round(lunch/total*100):0}%</span></div>
      </div>
    </div>
  );
}

function Badge({ v }) {
  const map = { active:'green', paused:'amber', cancelled:'grey', pending:'blue' };
  return <span className={`badge ${map[v]||'grey'}`}><span className="dot" />{v}</span>;
}
const BLANK = { email:'', name:'', phone:'', tier:'club', seats:1, status:'active',
  payfast_token:'', addr_line1:'', addr_line2:'', city:'', province:'', postal_code:'', country:'South Africa', notes:'' };

export default function AdminHome() {
  const [token, setToken] = useState(null);
  const [data, setData] = useState({ members: [], payments: [], events: [], attendance: [] });
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null); // member object, {} for new, or null
  const [form, setForm] = useState(BLANK);
  const [onboarding, setOnboarding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [payAmt, setPayAmt] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [tab, setTab] = useState('members');       // members | interest
  const [convertingId, setConvertingId] = useState(null); // interest being promoted

  async function load() {
    const { data: s } = await supabase.auth.getSession();
    const t = s.session?.access_token; setToken(t);
    const res = await fetch('/api/admin/members', { headers: { Authorization: `Bearer ${t}` } });
    const j = await res.json();
    setData(j); setLoading(false);
  }
  useEffect(() => { load(); }, []);

  // Always use a LIVE token for writes. The token captured at page load expires
  // after ~1h; reusing it made every save fail with "forbidden" once it went
  // stale. getSession() returns a valid token, refreshing it if needed.
  async function freshToken() {
    const { data: s } = await supabase.auth.getSession();
    const t = s.session?.access_token;
    if (t) setToken(t);
    return t || token;
  }

  const members = data.members || [];
  const interests = data.interests || [];
  // Event attendance per member (e.g. the launch lunch), kept after a tier change
  const attendedByMember = useMemo(() => {
    const map = {};
    (data.attendance || []).forEach((a) => { (map[a.member_id] ||= []).push(a); });
    return map;
  }, [data.attendance]);
  const active = members.filter((m) => m.status === 'active');
  const paused = members.filter((m) => m.status === 'paused');
  const revenue = (data.payments || []).filter((p) => p.status === 'complete').reduce((s, p) => s + Number(p.amount || 0), 0);
  const clubActive = active.filter((m)=>m.tier!=='lunch').length;
  const lunchActive = active.filter((m)=>m.tier==='lunch').length;
  const pendingReq = (data.events || []).filter((e) => e.outcome === 'pending' || e.outcome === 'no_token');

  // Revenue by month (last 6) from completed payments - drives the hero sparkline + trend chart.
  const monthly = useMemo(() => {
    const now = new Date(); const months = [];
    for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({ y: d.getFullYear(), m: d.getMonth(), label: d.toLocaleDateString('en-ZA', { month: 'short' }), total: 0 }); }
    (data.payments || []).filter((p) => p.status === 'complete').forEach((p) => {
      const d = new Date(p.created_at); const slot = months.find((x) => x.y === d.getFullYear() && x.m === d.getMonth());
      if (slot) slot.total += Number(p.amount || 0);
    });
    return months;
  }, [data.payments]);
  const chMax = Math.max(1, ...monthly.map((m) => m.total));
  const chPts = monthly.map((m, i) => [20 + i * 112, 180 - (m.total / chMax) * 150]);
  const chLine = 'M' + chPts.map((p) => `${p[0]},${p[1].toFixed(1)}`).join(' L');
  const chArea = `${chLine} L${chPts[5][0]},180 L20,180 Z`;

  const filtered = useMemo(() => members.filter((m) =>
    `${m.name} ${m.email} ${m.city||''} ${m.discount_code||''}`.toLowerCase().includes(q.toLowerCase())
  ), [members, q]);

  function openNew() { setForm({ ...BLANK }); setEditing({}); setMsg(''); setConvertingId(null); }
  function openEdit(m) { setForm({ ...BLANK, ...Object.fromEntries(Object.keys(BLANK).map((k)=>[k, m[k] ?? BLANK[k]])) }); setEditing(m); setMsg(''); setConvertingId(null); }
  const set = (k,v) => setForm((f)=>({ ...f, [k]: v }));

  // Prefill the add-member form from an interest, so converting a lead by hand
  // carries their details. On save we mark the interest converted (see save()).
  function addInterestAsMember(i) {
    setForm({ ...BLANK, name:i.name||'', email:i.email||'', phone:i.phone||'',
      tier:i.tier||'club', seats:i.seats||1, status:'active',
      addr_line1:i.addr_line1||'', addr_line2:i.addr_line2||'', city:i.city||'',
      province:i.province||'', postal_code:i.postal_code||'', country:i.country||'South Africa' });
    setConvertingId(i.id); setEditing({}); setMsg('');
  }
  async function removeInterest(id) {
    if (!confirm('Remove this interest?')) return;
    await fetch(`/api/admin/interests?id=${id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${await freshToken()}` } });
    load();
  }

  async function save() {
    setSaving(true); setMsg('');
    const isNew = !editing.id;
    const res = await fetch('/api/admin/members', {
      method: isNew ? 'POST' : 'PATCH',
      headers: { Authorization: `Bearer ${await freshToken()}`, 'Content-Type':'application/json' },
      body: JSON.stringify(isNew ? form : { id: editing.id, ...form }),
    });
    setSaving(false);
    if (res.ok) {
      if (convertingId) {
        try { await fetch('/api/admin/interests', { method:'PATCH', headers:{ Authorization:`Bearer ${await freshToken()}`, 'Content-Type':'application/json' }, body: JSON.stringify({ id: convertingId }) }); } catch {}
        setConvertingId(null);
      }
      setEditing(null); load();
    } else { const j = await res.json().catch(()=>({})); setMsg(j.error || 'Could not save'); }
  }
  async function removeMember() {
    if (!confirm(`Remove ${form.name}? This cannot be undone.`)) return;
    await fetch(`/api/admin/members?id=${editing.id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${await freshToken()}` } });
    setEditing(null); load();
  }
  async function subAction(action) {
    if (!confirm(`${action === 'resume' ? 'Resume' : action[0].toUpperCase()+action.slice(1)} this subscription in Payfast?`)) return;
    const res = await fetch('/api/admin/subscription', { method:'POST', headers:{ Authorization:`Bearer ${await freshToken()}`, 'Content-Type':'application/json' }, body: JSON.stringify({ memberId: editing.id, action }) });
    const j = await res.json();
    if (j.outcome === 'done') { setMsg(`Subscription ${action === 'resume' ? 'resumed' : action+'d'}.`); setForm((f)=>({ ...f, status: j.status })); load(); }
    else if (j.outcome === 'no_token') setMsg('No Payfast token saved for this member, add it first, then try again.');
    else setMsg('Payfast did not confirm. Logged as a pending request, action it in Payfast if needed.');
  }
  function copy(text, label) { navigator.clipboard?.writeText(text); setMsg(`✓ ${label} copied.`); }

  function exportDelivery() {
    const esc = (v) => String(v ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const addr = (m) => {
      const l1 = [m.addr_line1, m.addr_line2].filter(Boolean).join(', ');
      const l2 = [[m.city, m.province].filter(Boolean).join(', '), m.postal_code].filter(Boolean).join(' ');
      const lines = [l1, l2].filter(Boolean).map(esc);
      return lines.length ? lines.join('<br>') : '<span class="none">— no address on file —</span>';
    };
    const card = (m, showSeats) => {
      const seats = showSeats && m.seats
        ? `<span class="m-meta">· ${esc(m.seats)} lunch seat${String(m.seats) === '1' ? '' : 's'}</span>` : '';
      return `<div class="m"><span class="tick"></span><div class="m-body">`
        + `<div class="m-top"><span class="m-name">${esc(m.name || '—')}${seats}</span>`
        + `<span class="m-phone">${esc(m.phone || '')}</span></div>`
        + `<div class="m-addr">${addr(m)}</div></div></div>`;
    };
    const section = (title, list, showSeats) => `<section class="tier">`
      + `<div class="t-head"><h1>${title}</h1>`
      + `<span class="t-count">${list.length} member${list.length === 1 ? '' : 's'} to deliver</span></div>`
      + (list.length ? list.map((m) => card(m, showSeats)).join('') : '<p class="none">None.</p>')
      + `</section>`;
    const lunch = active.filter((m) => m.tier === 'lunch');
    const club = active.filter((m) => m.tier !== 'lunch');
    const today = new Date().toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' });
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Delivery run — ${today}</title>`
      + `<style>`
      + `@page{size:A4;margin:18mm 16mm}`
      + `*{box-sizing:border-box}`
      + `body{font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1a1a1a;margin:0;font-size:12.5px}`
      + `.tier{break-before:page} .tier:first-child{break-before:auto}`
      + `.t-head{border-bottom:2px solid #952B2A;padding-bottom:8px;margin:0 0 14px;display:flex;align-items:baseline;justify-content:space-between}`
      + `.t-head h1{font-family:Georgia,'Times New Roman',serif;font-size:34px;font-weight:600;letter-spacing:-.01em;margin:0;color:#141414}`
      + `.t-count{font-size:11px;text-transform:uppercase;letter-spacing:.14em;color:#952B2A;font-weight:700}`
      + `.m{display:flex;gap:12px;align-items:flex-start;break-inside:avoid;padding:9px 0;border-bottom:1px solid #e6e6e6}`
      + `.tick{flex:0 0 auto;width:15px;height:15px;border:1.5px solid #bbb;border-radius:3px;margin-top:2px}`
      + `.m-body{flex:1 1 auto}`
      + `.m-top{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-bottom:2px}`
      + `.m-name{font-size:14.5px;font-weight:700} .m-meta{color:#952B2A;font-size:11.5px;font-weight:600;margin-left:6px}`
      + `.m-phone{color:#555;font-size:12.5px;white-space:nowrap}`
      + `.m-addr{color:#333;line-height:1.45}`
      + `.none{color:#999;font-style:italic}`
      + `</style></head><body>`
      + section('Lunch Members', lunch, true)
      + section('Classic Members', club, false)
      + `<script>window.onload=function(){window.print();}<\/script>`
      + `</body></html>`;
    const w = window.open('', '_blank');
    if (!w) { alert('Allow pop-ups to print the delivery list.'); return; }
    w.document.write(html); w.document.close();
  }

  async function syncDates() {
    setSyncing(true); setSyncMsg('Syncing…');
    const res = await fetch('/api/admin/sync-subscriptions', { method:'POST', headers:{ Authorization:`Bearer ${await freshToken()}` } });
    const j = await res.json().catch(()=>({}));
    setSyncing(false);
    if (res.ok) {
      const errNote = j.failed?.length ? ` First error from Payfast: ${String(j.failed[0].error).slice(0,200)}` : '';
      setSyncMsg(`${j.withToken} member${j.withToken===1?'':'s'} have a saved token · ${j.updated} got a date from Payfast${j.failed?.length?` · ${j.failed.length} failed.${errNote}`:'.'}`);
      load();
    }
    else setSyncMsg(j.error || 'Sync failed');
  }

  async function recordPayment() {
    if (!editing?.id) return;
    const amount = Number(payAmt);
    if (!amount || amount <= 0) { setMsg('Enter a valid amount.'); return; }
    if (!window.confirm(`Record a completed payment of R${amount} for ${form.name}? This adds to Payments received.`)) return;
    const res = await fetch('/api/admin/payment', { method:'POST', headers:{ Authorization:`Bearer ${await freshToken()}`, 'Content-Type':'application/json' }, body: JSON.stringify({ member_id: editing.id, amount }) });
    const j = await res.json().catch(()=>({}));
    if (res.ok) { setMsg(`✓ Payment of R${amount} recorded.`); setPayAmt(''); load(); }
    else setMsg(j.error || 'Could not record payment');
  }

  async function onboard() {
    if (!editing?.id) return;
    if (!window.confirm('Run the welcome pipeline? This generates the discount code, creates the WooCommerce coupon, and adds the member to Mailchimp - which sends the welcome email.')) return;
    setOnboarding(true); setMsg('');
    const res = await fetch('/api/admin/onboard', { method:'POST', headers:{ Authorization:`Bearer ${await freshToken()}`, 'Content-Type':'application/json' }, body: JSON.stringify({ id: editing.id }) });
    const j = await res.json().catch(()=>({}));
    setOnboarding(false);
    if (res.ok) {
      setMsg(`✓ Welcome run - discount: ${j.steps.discount}; coupon: ${j.steps.coupon}; Mailchimp: ${j.steps.mailchimp}.`);
      if (j.code) setForm((f)=>({ ...f, discount_code: j.code }));
      load();
    } else setMsg(j.error || 'Onboarding failed');
  }

  const portalUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const cardLink = form.payfast_token ? `${CARD_BASE}/${form.payfast_token}` : '';
  const tierAmount = form.tier === 'club' ? 2500 : (Number(form.seats) >= 2 ? 5500 : 4000);

  if (loading) return <DashboardSkeleton />;

  const itnFailures = data.itnFailures || [];

  return (
    <>
      {itnFailures.length > 0 && (
        <div className="banner red">
          <div className="banner-title">⚠ {itnFailures.length} payment notification{itnFailures.length===1?'':'s'} failed verification in the last 14 days</div>
          <div className="hint mb-sm">Payfast sent these but the app rejected them, so the member may be stuck on pending. Find the member below, open them, and use "Onboard &amp; send welcome".</div>
          {itnFailures.slice(0,5).map((f,i)=>(
            <div key={i} className="sub flex-row">
              <span className="code">{f.email||'—'}</span>
              <span>{rand(f.amount||0)}</span>
              <span style={{ color:'var(--red)' }}>{f.result}</span>
              <span>{shortDate(f.created_at)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="head between">
        <div><h1>Subscriptions</h1><p>{members.length} members · {active.length} active</p></div>
        <div className="flex-row">
          <button className="btn ghost" onClick={syncDates} disabled={syncing}>{syncing?'Syncing…':'Sync next payment dates'}</button>
          <button className="btn ghost" onClick={exportDelivery} disabled={active.length===0}>Print delivery list</button>
          <button className="btn" onClick={openNew}>+ Add member</button>
        </div>
      </div>

      <div className="seg mb-md" role="tablist" style={{width:'max-content',maxWidth:'100%'}}>
        <button role="tab" aria-selected={tab==='members'} className={tab==='members'?'on':''} onClick={()=>setTab('members')}>Members ({members.length})</button>
        <button role="tab" aria-selected={tab==='interest'} className={tab==='interest'?'on':''} onClick={()=>setTab('interest')}>Showed interest ({interests.length})</button>
      </div>

      {syncMsg && (
        <div className="banner between">
          <span className="hint" style={{ color: syncMsg.includes('failed') ? 'var(--red)' : 'var(--ink)' }}>{syncMsg}</span>
          <button className="x" onClick={()=>setSyncMsg('')} aria-label="Dismiss">×</button>
        </div>
      )}

      {tab==='members' && (<>
      <div className="ov-grid">
        <div className="ov-hero">
          <div className="lab">Payments received</div>
          <div className="big">{rand(revenue)}</div>
          <div className="sub">{active.length} active members · {members.length} total</div>
          <div className="spark">
            {monthly.map((m, i) => (
              <i key={i} className={i === 5 ? 'cur' : ''} style={{ '--h': Math.max(5, Math.round(m.total / chMax * 100)) + '%', animationDelay: (i * 80) + 'ms' }} />
            ))}
          </div>
        </div>
        <div className="ov-chart">
          <div className="ch-h"><h3>Revenue trend</h3><span>Last 6 months</span></div>
          <svg viewBox="0 0 600 200" width="100%" height="150" preserveAspectRatio="none" style={{ display:'block' }}>
            <defs><linearGradient id="ovgrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--red-bright)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--red-bright)" stopOpacity="0" /></linearGradient></defs>
            <path className="ov-area" d={chArea} />
            <path className="ov-line" d={chLine} />
            <circle className="ov-dot" cx={chPts[5][0]} cy={chPts[5][1]} r="5" />
          </svg>
          <div className="ov-xlabels">{monthly.map((m, i) => <span key={i}>{m.label}</span>)}</div>
        </div>
      </div>

      <div className="stats stagger">
        <div className="stat"><div className="l">Active members</div><div className="v"><CountUp value={active.length} /></div></div>
        <div className="stat"><div className="l">Paused</div><div className="v"><CountUp value={paused.length} /></div></div>
        <div className="stat"><div className="l">Showed interest</div><div className="v"><CountUp value={interests.length} /></div></div>
        <div className="stat"><div className="l">Requests to action</div><div className="v"><CountUp value={pendingReq.length} /></div></div>
      </div>

      {active.length > 0 && (
        <div className="card pad" style={{ marginBottom: 18, maxWidth: 480 }}>
          <h3 style={{ marginBottom: 14 }}>Active members by tier</h3>
          <Donut club={clubActive} lunch={lunchActive} />
        </div>
      )}

      <input className="input search" placeholder="Search name, email, town, code…" value={q} onChange={(e)=>setQ(e.target.value)} />

      <div className="card subs">
        <div className="rowh"><div>Member</div><div>Tier</div><div>Status</div><div>Address</div><div>Next · code</div></div>
        {filtered.length === 0 ? <div className="empty">No members yet.</div> :
          filtered.map((m) => {
            const next = m.next_payment_date || (m.status==='active' ? nextQuarterly(m.start_date || m.created_at) : '');
            return (
            <div className="row" key={m.id} style={{ cursor:'pointer' }} onClick={()=>openEdit(m)}>
              <div className="min0"><div className="nm">{m.name}</div><div className="sub">{m.email}</div></div>
              <div><span className="badge grey"><span className="dot" />{m.tier==='lunch'?`Lunch ×${m.seats||1}`:'Club'}</span></div>
              <div><Badge v={m.status} /></div>
              <div>{m.addr_line1 ? <span className="badge grey"><span className="dot" />Complete</span> : <span className="badge red"><span className="dot" />No address</span>}</div>
              <div className="sub">{next ? <>{shortDate(next)}{!m.next_payment_date && <span style={{opacity:.6}}> (est.)</span>}</> : '—'}<br/>{m.discount_code ? <span className="code">{m.discount_code}</span> : ''}</div>
            </div>
          );})}
      </div>
      </>)}

      {tab==='interest' && (
        <div className="card subs">
          <div className="rowh"><div>Name</div><div>Phone</div><div>Plan</div><div>Address</div><div>When · action</div></div>
          {interests.length === 0 ? <div className="empty">No one on the interest list yet.</div> :
            interests.map((i) => (
              <div className="row" key={i.id} style={{ cursor:'default' }}>
                <div><div className="nm">{i.name||'—'}</div><div className="sub">{i.email}</div></div>
                <div className="sub">{i.phone||'—'}</div>
                <div><span className="badge grey"><span className="dot" />{i.tier==='lunch'?`Lunch ×${i.seats||1}`:'Club'}</span></div>
                <div className="sub">{i.addr_line1 ? `${i.addr_line1}${i.addr_line2?', '+i.addr_line2:''}, ${i.city||''} ${i.postal_code||''}` : '— not provided —'}</div>
                <div className="sub">{shortDate(i.created_at)}<br/>
                  <span style={{ display:'inline-flex', gap:6, marginTop:4, flexWrap:'wrap' }}>
                    <button className="btn sm" onClick={()=>addInterestAsMember(i)}>Add as member</button>
                    <button className="btn sm ghost" onClick={()=>removeInterest(i.id)}>Remove</button>
                  </span>
                </div>
              </div>
            ))}
        </div>
      )}

      {editing && (
        <div className="pf-overlay open" onMouseDown={()=>setEditing(null)}>
          <div className="pf-modal light" onMouseDown={(e)=>e.stopPropagation()}>
            <button className="pf-close" onClick={()=>setEditing(null)} aria-label="Close">×</button>
            <h3>{editing.id ? form.name || 'Member' : 'Add member'}</h3>

            <div className="grp">Member</div>
            <div className="r2"><L t="Name"><input className="input" value={form.name} onChange={(e)=>set('name',e.target.value)} /></L>
              <L t="Email"><input className="input" value={form.email} onChange={(e)=>set('email',e.target.value)} /></L></div>
            <div className="r2"><L t="Phone"><input className="input" value={form.phone} onChange={(e)=>set('phone',e.target.value)} /></L>
              <L t="Status"><div className="seg">
                {['active','pending','paused','cancelled'].map(s=>(
                  <button type="button" key={s} className={form.status===s?'on':''} onClick={()=>set('status',s)} style={{textTransform:'capitalize'}}>{s}</button>
                ))}</div></L></div>
            <L t="Membership">
              <div className="seg">
                {[['club','The Club'],['lunch1','Club + Lunch ×1'],['lunch2','Club + Lunch ×2']].map(([v,lab])=>{
                  const cur=form.tier==='club'?'club':(Number(form.seats)>=2?'lunch2':'lunch1');
                  return <button type="button" key={v} className={cur===v?'on':''} onClick={()=>{ if(v==='club'){set('tier','club');set('seats',1);} else if(v==='lunch1'){set('tier','lunch');set('seats',1);} else {set('tier','lunch');set('seats',2);} }}>{lab}</button>;
                })}
              </div></L>

            {editing.id && attendedByMember[editing.id]?.length > 0 && (
              <>
                <div className="grp">Events attended</div>
                {attendedByMember[editing.id].map((a, idx) => (
                  <p key={idx} className="hint" style={{ marginBottom: 6 }}>
                    <b>{a.events?.name || 'Event'}</b>
                    {a.events?.event_date ? ` · ${shortDate(a.events.event_date)}` : ''}
                    {a.seats > 1 ? ` · ${a.seats} seats` : ''}
                    {a.events?.venue ? ` · ${a.events.venue}` : ''}
                  </p>
                ))}
              </>
            )}

            <div className="grp">Delivery address</div>
            <L t="Address line 1"><input className="input" value={form.addr_line1} onChange={(e)=>set('addr_line1',e.target.value)} /></L>
            <L t="Address line 2"><input className="input" value={form.addr_line2} onChange={(e)=>set('addr_line2',e.target.value)} /></L>
            <div className="r2"><L t="City / town"><input className="input" value={form.city} onChange={(e)=>set('city',e.target.value)} /></L>
              <L t="Province"><input className="input" value={form.province} onChange={(e)=>set('province',e.target.value)} /></L></div>
            <L t="Postal code"><input className="input" value={form.postal_code} onChange={(e)=>set('postal_code',e.target.value)} /></L>

            <div className="grp">Payfast & billing</div>
            <L t="Payfast subscription token (needed to pause / cancel / card update)">
              <input className="input" value={form.payfast_token} onChange={(e)=>set('payfast_token',e.target.value)} placeholder="e.g. 48017729-8932-…" /></L>
            {editing.id && (
              <div className="actionbar">
                {form.status === 'paused'
                  ? <button className="btn ghost sm" onClick={()=>subAction('resume')}>Resume billing</button>
                  : <button className="btn ghost sm" onClick={()=>subAction('pause')}>Pause billing</button>}
                {form.status !== 'cancelled' && <button className="btn ghost sm" onClick={()=>subAction('cancel')}>Cancel billing</button>}
                {cardLink
                  ? <button className="btn ghost sm" onClick={()=>copy(cardLink,'Card-update link')}>Copy card-update link</button>
                  : <span className="hint">Add a token to enable billing actions</span>}
              </div>
            )}

            {editing.id && (
              <>
                <div className="grp">Payments</div>
                <p className="hint" style={{ marginBottom:10 }}>Next payment: <b>{editing.next_payment_date ? shortDate(editing.next_payment_date) : '— not synced; add a token and hit "Sync next payment dates" —'}</b></p>
                <div className="actionbar">
                  <input className="input" style={{ maxWidth:150 }} type="number" placeholder={`Amount, e.g. ${tierAmount}`} value={payAmt} onChange={(e)=>setPayAmt(e.target.value)} />
                  <button className="btn ghost sm" onClick={recordPayment} disabled={!payAmt}>Record a payment</button>
                </div>
                <p className="hint">Records a completed payment so "Payments received" is correct - use it to reconcile a charge Payfast took but the app missed.</p>
              </>
            )}

            {editing.id && (
              <>
                <div className="grp">Member portal</div>
                <p className="hint">The member signs in at your app address with their email and manages their own address and subscription. Send them this link:</p>
                <div className="actionbar">
                  <button className="btn ghost sm" onClick={()=>copy(portalUrl,'Portal link')}>Copy portal link</button>
                  {form.email && <button className="btn ghost sm" onClick={()=>copy(form.email,'Email')}>Copy email</button>}
                  {form.discount_code && <span className="hint">Discount code: <span className="code">{form.discount_code}</span></span>}
                </div>
              </>
            )}

            {editing.id && (
              <>
                <div className="grp">Welcome &amp; discount</div>
                <p className="hint">For a member added by hand, or whose payment never reached the app (old customer, stale page). Generates the discount code, creates the WooCommerce coupon, and adds them to Mailchimp so the welcome email fires. Safe to run once; re-running reuses the existing code and won't duplicate the coupon.</p>
                <div className="actionbar">
                  <button className="btn sm" onClick={onboard} disabled={onboarding}>{onboarding?'Running…':(form.discount_code?'Re-send welcome':'Onboard & send welcome')}</button>
                  {form.discount_code && <span className="hint">Current code: <span className="code">{form.discount_code}</span></span>}
                </div>
              </>
            )}

            <L t="Notes"><textarea className="input" rows="2" value={form.notes} onChange={(e)=>set('notes',e.target.value)} /></L>

            {msg && <p className="hint" style={{ color: msg.startsWith('✓')?'var(--green)':'var(--red)' }}>{msg}</p>}

            <div className="foot2">
              {editing.id ? <button className="btn ghost sm" onClick={removeMember} style={{ marginRight:'auto', color:'var(--red)' }}>Delete</button> : <span style={{ marginRight:'auto' }} />}
              <button className="btn ghost" onClick={()=>setEditing(null)}>Close</button>
              <button className="btn" onClick={save} disabled={saving || !form.name}>{saving?'Saving…':'Save'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function L({ t, children }) { return <label style={{ display:'block', marginBottom:12 }}><span className="field">{t}</span>{children}</label>; }
