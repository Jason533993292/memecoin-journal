"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import { calculatePositions, emptyInvestingBook, parseInvestingBook, type InvestingBook, type PurchasePlan } from "../lib/investing";

const today = () => new Date().toISOString().slice(0,10);
const money = (n: number) => new Intl.NumberFormat(undefined,{style:'currency',currency:'USD'}).format(n);
const fieldClass = "w-full rounded-lg border border-[#d8d7d3] bg-white p-2 text-sm";
function Field({name,label,type='text',value,required=true}:{name:string;label:string;type?:string;value?:string|number;required?:boolean}) {
  return <label className="block text-xs font-medium">{label}<input className={fieldClass} name={name} type={type} defaultValue={value} required={required} maxLength={2000} step={type==='number'?'any':undefined} min={type==='number'?0:undefined} onWheel={e => { if (type==='number') e.currentTarget.blur(); }}/></label>;
}
export default function InvestingView() {
  const {user} = useAuth();
  const [book,setBook] = useState<InvestingBook>(emptyInvestingBook);
  const [version,setVersion] = useState<string|null>(null);
  const [ready,setReady] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('Loading private investing preview…');
  const [tab,setTab] = useState('positions');
  const [plan,setPlan] = useState<PurchasePlan|null>(null);
  const [editing,setEditing] = useState('');
  async function request(method='GET',next?:InvestingBook) {
    const token = await user!.getIdToken();
    const response = await fetch('/api/investing',{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},cache:'no-store',body:next?JSON.stringify({book:next,version}):undefined});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }
  useEffect(() => {
    let active=true;
    void (async () => { try { const data=await request(); if(active){setBook(data.book);setVersion(data.version);setReady(true);setMessage('');} } catch(e){if(active)setMessage(e instanceof Error?e.message:'Could not load.');} })();
    return () => {active=false;};
    // Load once per account; explicit refresh handles concurrency conflicts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[user?.uid]);
  async function save(next:InvestingBook) {
    setBusy(true);
    try {const clean=parseInvestingBook(next);const data=await request('PUT',clean);setBook(clean);setVersion(data.version);setMessage('Saved.');return true;}
    catch(e){setMessage(e instanceof Error?e.message:'Save failed.');return false;}
    finally{setBusy(false);}
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form=event.currentTarget; const data=new FormData(form);
    const str=(key:string)=>String(data.get(key)||'').trim(); const num=(key:string)=>Number(str(key));
    const id=editing||crypto.randomUUID(); const asset=str('asset').toUpperCase(); const network=str('network').toLowerCase();
    let next=book;
    if(tab==='transactions'){
      const transaction={id,asset,network,side:str('side') as 'buy'|'sell',quantity:num('quantity'),priceUsd:num('priceUsd'),feeUsd:num('feeUsd'),date:str('date'),note:str('note')};
      next={...book,transactions:editing?book.transactions.map(t=>t.id===editing?transaction:t):[...book.transactions,transaction]};
      if(plan){
        const date=new Date(plan.nextDate+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+plan.everyDays);
        next.plans=book.plans.map(p=>p.id===plan.id?{...p,nextDate:date.toISOString().slice(0,10)}:p);
      }
    }else if(tab==='recurring') next={...book,plans:[...book.plans,{id,asset,network,budgetUsd:num('budgetUsd'),everyDays:num('everyDays'),nextDate:str('nextDate'),active:true}]};
    else {
      const thesis={id,asset,network,reasoning:str('reasoning'),risks:str('risks'),invalidation:str('invalidation'),horizon:str('horizon'),reviewDate:str('reviewDate')};
      next={...book,theses:editing?book.theses.map(t=>t.id===editing?thesis:t):[...book.theses,thesis]};
    }
    if(await save(next)){form.reset();setEditing('');setPlan(null);}
  }
  const positions=calculatePositions(book.transactions);
  const editTransaction=book.transactions.find(t=>t.id===editing);
  const editThesis=book.theses.find(t=>t.id===editing);
  function navigate(next:string){setTab(next);setEditing('');setPlan(null);}
  function exportBook(){const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,book},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='crypto-investing.json';a.click();URL.revokeObjectURL(url);}
  return <section className="journal-page space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold">Crypto investing <span className="text-xs font-medium">Private preview</span></h1><p className="text-sm text-[#787774]">Manual spot transactions · USD accounting · average-cost method</p></div><button disabled={!ready} onClick={exportBook} className="rounded-lg border px-3 py-2 text-sm">Export investing records</button></header>
    <p role="status" aria-live="polite" className="text-sm">{message}</p>
    {!ready && <button onClick={()=>window.location.reload()} className="rounded-lg border px-3 py-2">Retry</button>}
    <nav aria-label="Investing sections" className="flex flex-wrap gap-2">{['positions','transactions','recurring','theses'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>navigate(t)} className={`rounded-lg px-4 py-2 text-sm capitalize ${tab===t?'bg-[#1a73ca] text-white':'border'}`}>{t}</button>)}</nav>
    {ready && <>
    {tab==='positions' && <><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl border p-4">Remaining cost basis<strong className="block text-xl">{money(positions.reduce((s,p)=>s+p.costUsd,0))}</strong></div><div className="rounded-xl border p-4">Realized P&amp;L<strong className="block text-xl">{money(positions.reduce((s,p)=>s+p.realizedUsd,0))}</strong></div></div><p className="text-xs text-[#787774]">Current market value and unrealized P&amp;L are unavailable until reliable pricing is connected. Transfers and leveraged products are not supported in this preview.</p>{!positions.length && <p>No positions yet. Record your first buy in Transactions.</p>}<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Asset / network','Status','Held','Average cost','Remaining cost','Realized P&L'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{positions.map(p=><tr key={p.network+':'+p.asset} className="border-t"><td className="p-2">{p.asset} / {p.network}</td><td>{p.quantity?'Open':'Closed'}</td><td>{p.quantity.toLocaleString(undefined,{maximumSignificantDigits:12})}</td><td>{p.quantity?money(p.costUsd/p.quantity):'—'}</td><td>{money(p.costUsd)}</td><td>{money(p.realizedUsd)}</td></tr>)}</tbody></table></div></>}
    {tab!=='positions' && <form key={tab+editing+(plan?.id||'')} onSubmit={submit} className="rounded-xl border p-4 space-y-4"><h2 className="font-semibold">{editing?'Edit':plan?'Confirm completed recurring purchase':'Add'} {tab==='transactions'?'transaction':tab==='recurring'?'purchase reminder':'investment thesis'}</h2>{plan && <p className="text-sm">Planned budget: {money(plan.budgetUsd)}. Enter the actual quantity, USD price and fees. Saving moves this reminder forward once.</p>}<fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      <Field name="asset" label="Asset code (e.g. BTC, ETH; use a distinct code for each token)" value={plan?.asset||editTransaction?.asset||editThesis?.asset}/><Field name="network" label="Network (e.g. bitcoin, ethereum, solana)" value={plan?.network||editTransaction?.network||editThesis?.network}/>
      {tab==='transactions' && <><label className="text-xs font-medium">Action<select name="side" defaultValue={editTransaction?.side||'buy'} className={fieldClass}><option value="buy">Buy</option>{!plan&&<option value="sell">Sell</option>}</select></label><Field name="date" label="Execution date (UTC)" type="date" value={editTransaction?.date||today()}/><Field name="quantity" label="Asset quantity" type="number" value={editTransaction?.quantity}/><Field name="priceUsd" label="Actual unit price (USD)" type="number" value={editTransaction?.priceUsd}/><Field name="feeUsd" label="Fees (USD equivalent)" type="number" value={editTransaction?.feeUsd??0}/><Field name="note" label="Why did you buy or sell?" required={false} value={editTransaction?.note}/></>}
      {tab==='recurring' && <><Field name="budgetUsd" label="Planned budget (USD)" type="number"/><Field name="everyDays" label="Repeat every N days" type="number" value={7}/><Field name="nextDate" label="Next reminder date" type="date" value={today()}/><p className="text-xs">Reminders only. The journal does not place orders or automatically invent purchases.</p></>}
      {tab==='theses' && <><Field name="horizon" label="Time horizon" value={editThesis?.horizon}/><Field name="reviewDate" label="Review date" type="date" value={editThesis?.reviewDate||today()}/>{(['reasoning','risks','invalidation'] as const).map(name=><label key={name} className="text-xs capitalize">{name}<textarea required maxLength={2000} name={name} defaultValue={editThesis?.[name]} className={fieldClass}/></label>)}</>}
    </fieldset><button disabled={busy||!ready} className="rounded-lg bg-[#1a73ca] px-4 py-2 text-white disabled:opacity-50">{busy?'Saving…':'Save'}</button>{(editing||plan)&&<button type="button" className="ml-3 text-sm underline" onClick={()=>{setEditing('');setPlan(null);}}>Cancel edit</button>}</form>}
    {tab==='transactions' && [...book.transactions].reverse().map(t=><article key={t.id} className="flex flex-wrap justify-between gap-2 rounded-xl border p-3"><div><strong>{t.side.toUpperCase()} {t.quantity} {t.asset}</strong><p className="text-xs">{t.network} · {t.date} · {money(t.priceUsd)} per unit · {money(t.feeUsd)} fees</p><p className="text-sm">{t.note}</p></div><div><button disabled={busy} className="p-2 underline" onClick={()=>{setEditing(t.id);setPlan(null);}}>Edit</button><button disabled={busy} className="p-2 text-rose-600" onClick={()=>{if(window.confirm('Remove this transaction? Holdings will be recalculated.'))void save({...book,transactions:book.transactions.filter(x=>x.id!==t.id)});}}>Delete</button></div></article>)}
    {tab==='recurring' && book.plans.map(p=><article key={p.id} className="rounded-xl border p-3"><strong>{p.asset} / {p.network} · {money(p.budgetUsd)} every {p.everyDays} days</strong><p className="text-sm">{p.active?'Active':'Paused'} · Next: {p.nextDate}{p.active&&p.nextDate<=today()?' · Due':''}</p><button disabled={busy||!p.active} className="p-2 underline" onClick={()=>{setPlan(p);setEditing('');setTab('transactions');}}>Record completed purchase</button><button disabled={busy} className="p-2 underline" onClick={()=>void save({...book,plans:book.plans.map(x=>x.id===p.id?{...x,active:!x.active}:x)})}>{p.active?'Pause':'Resume'}</button><button disabled={busy} className="p-2 text-rose-600" onClick={()=>{if(window.confirm('Delete this reminder?'))void save({...book,plans:book.plans.filter(x=>x.id!==p.id)});}}>Delete</button></article>)}
    {tab==='theses' && book.theses.map(t=><article key={t.id} className="rounded-xl border p-4"><h2 className="font-semibold">{t.asset} / {t.network} · {t.horizon}</h2><p className="text-xs">Review: {t.reviewDate}</p><dl className="mt-2 space-y-2">{(['reasoning','risks','invalidation'] as const).map(k=><div key={k}><dt className="text-xs capitalize font-semibold">{k}</dt><dd className="whitespace-pre-wrap text-sm">{t[k]}</dd></div>)}</dl><button className="p-2 underline" onClick={()=>setEditing(t.id)}>Edit thesis</button><button disabled={busy} className="p-2 text-rose-600" onClick={()=>{if(window.confirm('Delete this thesis?'))void save({...book,theses:book.theses.filter(x=>x.id!==t.id)});}}>Delete</button></article>)}
    </>}
  </section>;
}
