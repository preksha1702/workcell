
"use strict";
// All operations call the Python API. The browser never changes a stock balance itself.
const $ = s => document.querySelector(s);
const page = $("#page"), modal = $("#modal");
const paths = {
 dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 orders:'M8 5H5v16h14V5h-3 M9 3h6v4H9z M9 12h6 M9 16h4',
 inventory:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5',
 products:'M2 8l10-5 10 5-10 5z M2 12l10 5 10-5 M2 16l10 5 10-5',
 ledger:'M3 6h17l-4-4 M21 18H4l4 4 M20 6l-4 4 M4 18l4-4',
 factory:'M3 21V4h4l1 10 6-5v5l7-5v12z M7 18h1 M12 18h1 M17 18h1',
 plus:'M12 5v14 M5 12h14',close:'M6 6l12 12M6 18 18 6',
 check:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l3 3 5-6',
 alert:'M11 4Q12 2 13 4L22 20H2Z M12 9v5 M12 17v.2',
 right:'M5 12h14M13 6l6 6-6 6',arrow:'M9 6l6 6-6 6',
 download:'M12 3v12 M7 10l5 5 5-5 M4 15v6h16v-6',
 help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M9 9a3 3 0 1 1 4 3l-1 1v1 M12 17v.1',
 menu:'M3 6h18M3 12h18M3 18h18',
 refresh:'M20 10a8 8 0 0 0-14-4L3 9 M3 4v5h5 M4 14a8 8 0 0 0 14 4l3-3 M21 20v-5h-5',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l4 2',
 calendar:'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16',
};
const icon = key => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = v => Number(v).toLocaleString('en-IN');
const money = n => '₹' + (n/100).toLocaleString('en-IN',{minimumFractionDigits:n%100?2:0,maximumFractionDigits:2});
const date = (s, opts={day:'numeric',month:'short'}) => new Date(s.slice(0,10)+'T12:00:00').toLocaleDateString('en-GB',opts);
const button = (text,action,id='',cls='',ico='') => `<button type="button" class="btn ${cls}" data-do="${action}" data-id="${id}">${ico?icon(ico):''}${text}</button>`;
const tag = name => `<span class="tag ${name.toLowerCase()}">${name}</span>`;
const empty = text => `<div class="empty">${text}</div>`;
const notice = (text,cls='') => `<div class="notice ${cls}"><div>${text}</div></div>`;
const fact = (label,value) => `<div class="fact"><small>${label}</small><b>${value}</b></div>`;
const table = (heads, rows, responsive=true) => `<div class="table"><table class="${responsive?'responsive':''}"><thead><tr>${heads.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
const pages = {dashboard:'Overview',orders:'Work orders',inventory:'Inventory',products:'Products & BOM',ledger:'Stock ledger'};
let state, materials, products, items, view, timer, period=7, busy=false;
function flash(text) {
    const toast = $('#toast');
    toast.textContent=text; toast.hidden=false; clearTimeout(timer);
    timer=setTimeout(()=>toast.hidden=true,3200);
}
async function load() {
    const res=await fetch('/api/state');
    if (!res.ok) throw Error('Could not load the database.');
    state=await res.json();
    items=Object.fromEntries(state.items.map(i=>[i.id,i]));
    materials=state.items.filter(i=>i.kind==='Material');
    products=state.items.filter(i=>i.kind==='Product');
}
function layout() {
    view=Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'dashboard';
    document.body.classList.remove('menu');
    modal.close();
    const nav = k => `<a class="nav ${k===view?'active':''}" href="#${k}">${icon(k)}${pages[k]}</a>`;
    $('#sidebar').innerHTML=`<a class="brand" href="#dashboard"><img src="logo.svg" alt="">Workcell</a>
        <div class="eyebrow">Production</div>${nav('dashboard')}${nav('orders')}
        <div class="eyebrow">Stock control</div>${nav('inventory')}${nav('products')}${nav('ledger')}
        <div class="push"><button class="nav" data-do="guide">${icon('help')}Demo guide</button>
        <div class="navfoot"><span class="circle">${icon('factory')}</span><div>Assembly unit<small>${state.demo?'Practice · resets on exit':'Local · saved on disk'}</small></div></div></div>`;
    $('#bar').innerHTML=`<div class="flex"><button class="tool mobile" data-do="menu" aria-label="Menu">${icon('menu')}</button>
        <span class="desktop muted">Workshop</span><span class="desktop muted">${icon('arrow')}</span><b>${pages[view]}</b></div>
        <div class="flex"><span class="dotline">${state.demo?'Practice mode':'Local database'}</span>
        <button class="tool" data-do="refresh" title="Refresh data" aria-label="Refresh data">${icon('refresh')}</button></div>`;
    if(view==='dashboard') dashboard(); else listPage();
}
function heading(title,description,actions) {
    return `<div class="pagehead"><div><h1>${title}</h1><p>${description}</p></div><div class="flex">${actions}</div></div>`;
}
function ordersTable(rows) {
    if(!rows.length) return empty("No matching work orders.");
    return table(['Work order','Product','Quantity','Due date','Status','Batch cost',''],rows.map(o=>{
        const active=['Planned','Running'].includes(o.status);
        const due=o.due===state.today?'Today':date(o.due,{day:'numeric',month:'short',year:'numeric'});
        return `<tr data-do="order" data-id="${o.id}"><td><button class="link" data-do="order" data-id="${o.id}">WO-${o.id}</button></td>
        <td class="wrap">${esc(items[o.product].name)}</td><td data-label="Qty">${fmt(o.quantity)}</td>
        <td data-label="Due" class="${active&&o.due<state.today?'red':''}">${due}</td><td>${tag(o.display)}</td>
        <td>${money(o.total)}</td><td class="desktop muted">${icon('arrow')}</td></tr>`;
    }).join(''));
}
function dashboard() {
    const open=state.orders.filter(o=>['Planned','Running'].includes(o.status));
    const running=open.filter(o=>o.status==='Running');
    const low=materials.filter(m=>m.balance<=m.minimum).sort((a,b)=>a.balance-b.balance);
    const sum=Object.values(state.days).slice(-7).reduce((a,b)=>a+b,0);
    const card=(name,value,detail,ico,color)=>`<div class="stat"><div class="stathead">${name}<span class="circle ${color}">${icon(ico)}</span></div><strong>${fmt(value)}</strong><small>${detail}</small></div>`;
    const newButton=button('New work order','plan','','primary','plus');
    page.innerHTML=heading('Production overview',date(state.today,{weekday:'long',day:'numeric',month:'long',year:'numeric'}),newButton)+`
    <div class="cards">
    ${card('Open orders',open.length,`${open.filter(o=>o.display==='Ready').length} ready to start`,'orders','blue')}
    ${card('In production',running.length,`${fmt(running.reduce((a,o)=>a+o.quantity,0))} units in progress`,'factory','violet')}
    ${card('Units passed',sum,'Last 7 days','check','mint')}
    ${card('Low stock',low.length,'At or below reorder level','alert','orange')}</div>
    ${!materials.length?`<div class="subhead">${notice('Start by adding your first material. Then define a product and plan a work order.')}${button('Add material','material','','','plus')}</div>`:''}
    <div class="split"><section class="panel chartwrap"><div class="subhead"><div><h2>Production output</h2><p>Units passed per day</p></div>
    <select id="period" class="compact" aria-label="Chart period"><option value="7">Last 7 days</option><option value="14">Last 14 days</option></select></div>
    <div id="plot"></div></section>
    <section class="panel"><div class="subhead"><div><h2>Stock alerts</h2><p>Materials to replenish</p></div><a class="plain" href="#inventory">Inventory ${icon('right')}</a></div>
    <div class="alerts">${low.map(m=>`<div class="flex alertrow"><span class="circle orange">${icon('inventory')}</span>
    <div class="grow"><b>${esc(m.name)}</b><small><strong>${fmt(m.balance)} left</strong> &nbsp;·&nbsp; Min ${fmt(m.minimum)}</small></div>
    ${button('Receive','receive',m.id,'tiny')}</div>`).join('')||empty("No low-stock materials.")}</div></section></div>
    <section class="panel"><div class="subhead"><h2>Production queue</h2><a href="#orders" class="plain">All work orders ${icon('right')}</a></div>
    ${ordersTable(open.sort((a,b)=>Number(b.display==='Shortage')-Number(a.display==='Shortage')||a.due.localeCompare(b.due)).slice(0,6))}</section>`;
    $('#period').value=period;
    $('#period').onchange=e=>{period=Number(e.target.value); chart()};
    chart();
}
function chart() {
    const vals=Object.entries(state.days).slice(-period);
    const max=Math.max(4,...vals.map(v=>v[1]));
    const step=max<=12?1:10**Math.max(0,Math.floor(Math.log10(max))-1)*5;
    const top=4*Math.ceil(max/4/step)*step;
    $('#plot').innerHTML=`<div class="chart ${period===14?'dense':''}">${[0,1,2,3,4].map(i=>`<div class="gridline" style="bottom:${25*i}%"><span>${top*i/4>=10000?(top*i/4000)+'k':top*i/4}</span></div>`).join('')}
    <div class="bars">${vals.map(([day,n])=>`<div class="col" title="${date(day)} · ${fmt(n)} passed"><div class="bar" style="height:${100*n/top}%"><b>${fmt(n)}</b></div><span class="axis">${period===7?date(day,{weekday:'short'}):Number(day.slice(-2))}</span></div>`).join('')}</div></div>`;
}


function listPage() {
    const config={
        orders:['Plan production, check materials and record quality results.','New work order','plan','orders',['Ready','Shortage','Running','Completed','Cancelled']],
        inventory:['Count raw materials and finished units in pieces.','Add material','material','stock',['Materials','Finished goods','Low stock']],
        products:['A bill of materials (BOM) lists the parts needed for one unit.','New product','product','stock',[]],
        ledger:['Trace every movement from receipt to dispatch.','','','movements',['Opening','Receipt','Issue','Output','Dispatch']]
    }[view];
    const [description,add,action,csv,options]=config;
    const buttons=`<a class="btn" href="/${csv}.csv" download>${icon('download')}${view==='products'?'Stock CSV':'Export CSV'}</a>`+(add?button(add,action,'','primary','plus'):'');
    page.innerHTML=heading(pages[view],description,buttons)+`<section class="panel"><div class="filter">
        <input type="search" aria-label="Search" placeholder="Search ${view==='orders'?'order, product or SKU':view==='ledger'?'item, order or reference':'name or SKU'}" id="search">
        ${options.length?`<select id="filter" aria-label="Filter"><option value="">${view==='orders'?'All statuses':view==='inventory'?'All items':'All events'}</option>${options.map(x=>`<option>${x}</option>`).join('')}</select>`:''}<small id="count"></small></div><div id="results"></div></section>`;
    $('#search').oninput=filterResults;
    if($('#filter')) $('#filter').onchange=filterResults;
    filterResults();
}
function filterResults() {
    const term=$('#search').value.toLowerCase().trim(), filter=$('#filter')?.value;
    const match=(i,extra='')=>(i.sku+' '+i.name+' '+extra).toLowerCase().includes(term);
    let rows,html;
    if(view==='orders') {
        rows=state.orders.filter(o=>match(items[o.product],'WO-'+o.id)&&(!filter||filter===o.display));
        html=ordersTable(rows);
    } else if(view==='inventory') {
        rows=state.items.filter(i=>match(i)&&(!filter||(filter==='Materials'&&i.kind==='Material')||
            (filter==='Finished goods'&&i.kind==='Product')||(filter==='Low stock'&&i.kind==='Material'&&i.balance<=i.minimum)));
        html=table(['Item','Type','On hand','Reorder level','Unit cost',''],rows.map(i=>{
            const m=i.kind==='Material',low=m&&i.balance<=i.minimum;
            return `<tr><td class="wrap bold">${esc(i.name)}<small>${esc(i.sku)}</small></td>
            <td>${m?'Material':'Finished'}</td><td class="bold ${low?'red':''}" data-label="Stock">${fmt(i.balance)}${low?' · Low':''}</td>
            <td data-label="Min">${m?fmt(i.minimum):'—'}</td><td data-label="Cost">${money(i.unit_cost??i.cost)}</td>
            <td>${m?button('Receive','receive',i.id,'tiny'):i.balance?button('Dispatch','dispatch',i.id,'tiny'):'—'}</td></tr>`;
        }).join(''));
    } else if(view==='products') {
        rows=products.filter(i=>match(i));
        html=table(['Product','Materials','Labour','Unit cost','Can build now',''],rows.map(p=>`<tr data-do="bom" data-id="${p.id}">
            <td class="wrap bold">${esc(p.name)}<small>${esc(p.sku)}</small></td>
            <td data-label="Parts">${p.parts.length}</td><td data-label="Labour">${money(p.cost)}</td>
            <td data-label="Cost" class="bold">${money(p.unit_cost)}</td><td data-label="Capacity">${fmt(p.capacity)}</td>
            <td>${button('View BOM','bom',p.id,'tiny')}</td></tr>`).join(''));
    } else {
        rows=state.moves.filter(m=>match(items[m.item],(m.work_order?'WO-'+m.work_order:'')+' '+m.note)&&(!filter||filter===m.event));
        html=table(['Date & time','Event','Item','Change','Reference','Order'],rows.map(m=>`<tr>
            <td>${date(m.stamp,{day:'numeric',month:'short',year:'numeric'})} <span class="muted">${m.stamp.slice(11,16)}</span></td>
            <td>${m.event}</td><td class="wrap">${esc(items[m.item].name)}</td>
            <td class="bold ${m.delta>0?'green':'red'}">${m.delta>0?'+':''}${fmt(m.delta)}</td>
            <td class="wrap muted">${esc(m.note)||'—'}</td><td>${m.work_order?`<button class="link" data-do="order" data-id="${m.work_order}">WO-${m.work_order}</button>`:'—'}</td></tr>`).join(''));
    }
    $('#count').textContent=rows.length+' '+(rows.length===1?'record':'records');
    $('#results').innerHTML=rows.length?html:empty('No records to show.');
}

// Reusable dialog. A form keeps its request ID across retries.
const field=(title,name,attrs='')=>`<label>${title}<input name="${name}" ${attrs}></label>`;
const qtyField=(title,name,value='',min=1,max=1000000)=>field(title,name,`type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${value}" required`);
const submit=t=>`<button class="btn primary" type="submit">${t}</button>`;
const back=button('Close','close');
function dialog(title,body,actions=back,save=null) {
    modal.innerHTML=`<form><div class="dialoghead between"><h2 id="dialogTitle">${title}</h2><button type="button" class="tool" aria-label="Close window" data-do="close">${icon('close')}</button></div>
        <div class="inner">${body}</div><div class="notice error" id="error" role="alert" hidden></div><div class="actions">${actions}</div></form>`;
    modal.scrollTop=0;
    if(!modal.open) modal.showModal();
    const token=crypto.randomUUID();
    $('#modal form').onsubmit=async e=>{
        e.preventDefault();
        if(!save||busy) return;
        const data=Object.fromEntries(new FormData(e.target));
        const send=e.target.querySelector('[type=submit]');
        const error=$('#error');
        error.hidden=true;
        let committed=false;
        try {
            const [action,payload,next]=save(data);
            busy=true; send.disabled=true;
            const res=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({token,action,data:payload})});
            const result=await res.json();
            if(!res.ok) throw Error(result.error);
            committed=true;
            await load();
            layout();
            next(result.id);
        } catch(err) {
            error.textContent=committed?'Saved. Refresh the browser to see the changes.':(err.message==='Failed to fetch'?'Connection lost. Check the local server and retry.':err.message);
            error.hidden=false;
            error.scrollIntoView({block:'nearest'});
        } finally {
            busy=false; send.disabled=committed;
        }
    };
}
function orderDetail(id) {
    const o=state.orders.find(o=>o.id===id);
    if(!o) return;
    const p=items[o.product],planned=o.status==='Planned',running=o.status==='Running';
    let actions=back,save=null;
    let body=`<div class="between"><h2>${esc(p.name)}</h2>${tag(o.display)}</div>
        <div class="two">${fact('Batch size',fmt(o.quantity)+' units')}${fact('Standard batch cost',money(o.total))}</div>
        <div class="between small"><span>Due ${date(o.due,{day:'numeric',month:'long',year:'numeric'})}</span><span>${money(p.unit_cost)} per unit</span></div>`;
    if(planned||running){
        const short=p.parts.find(l=>l.units*o.quantity>l.balance);
        if(planned&&short){
            const need=short.units*o.quantity-short.balance;
            body+=notice(`<b>Missing ${fmt(need)} × ${esc(short.name)}.</b> Receive the missing parts before starting this order.`,'warn');
        }
        body+=table(['Material','Per unit',planned?'Needed':'Issued',planned?'On hand':'Cost'],p.parts.map(l=>{
            const count=l.units*o.quantity;
            return `<tr><td class="wrap">${esc(l.name)}</td><td>${l.units}</td><td>${fmt(count)}</td>
            <td class="${planned&&count>l.balance?'red bold':''}">${planned?fmt(l.balance):money(l.cost*count)}</td></tr>`;
        }).join(''),false);
        if(planned) {
            actions=button('Cancel order','cancel',id,'red')+back;
            if(short){
                actions+=button('Receive stock','short',id,'primary');
            } else {
                body+=notice('All materials are available. Starting will deduct the quantities above.','good');
                actions+=submit('Start production');
                save=()=>['start',{id},orderDetail];
            }
        } else {
            body+=`<div class="between"><h3>Quality inspection</h3><b class="green" id="pass"></b></div>
                <div class="two">${qtyField('Rejected units','rejected',0,0,o.quantity)}${field('Reason if rejected','reason','maxlength="100" placeholder="e.g. Flicker"')}</div>
                <small>Finishing adds only passed units to inventory. Issued materials remain consumed.</small>`;
            actions+=submit('Finish order');
            save=d=>['finish',{id,rejected:Number(d.rejected),reason:d.reason},orderDetail];
        }
    } else if(o.status==='Completed'){
        const good=o.quantity-o.rejected;
        body+=notice(`<b>${fmt(good)} passed · ${fmt(o.rejected)} rejected</b> &nbsp;·&nbsp; ${(100*good/o.quantity).toFixed(1)}% yield`,good?'good':'warn')+
            (o.reason?`<p>Rejection reason — ${esc(o.reason)}</p>`:'')+
            `<div class="two">${fact('Cost per passed unit',good?money(Math.round(o.total/good)):'—')}${fact('Finished',date(o.finished))}</div>`;
        actions=button('View stock entries','trace',id)+button('Done','close','','primary');
    } else body+=notice('Cancelled before materials were issued.');
    dialog('WO-'+id,body,actions,save);
    if(running) {
        const rejected=$('[name=rejected]'),reason=$('[name=reason]');
        rejected.oninput=()=>{
            reason.required=Number(rejected.value)>0;
            $('#pass').textContent=rejected.validity.valid?fmt(o.quantity-Number(rejected.value))+' pass':'Check count';
        };
        rejected.oninput();
    }
}
function transfer(id,receiving=true,order=0,need=''){
    const i=items[id],type=receiving?'Receive stock':'Dispatch units';
    dialog(type,`<div><h2>${esc(i.name)}</h2><p>${esc(i.sku)} · ${fmt(i.balance)} on hand</p></div>
        ${qtyField('Quantity','quantity',need,1,receiving?1000000:i.balance)}
        ${field('Reference (optional)','note','maxlength="80" placeholder="Delivery note or reference"')}`,
        (order?button('Back','order',order):back)+submit(type),d=>[receiving?'receive':'dispatch',{id,quantity:Number(d.quantity),note:d.note},()=>{
            if(order) orderDetail(order);
            else flash(receiving?'Receipt saved.':'Dispatch saved.');
        }]);
}
function createPlan(selected) {
    if(!products.length) return dialog('Create a product first',notice('Work orders need a product with a bill of materials.'),back+button('New product','product','','primary'));
    dialog('New work order',`<label>Product<select name="product">${products.map(p=>`<option value="${p.id}" ${p.id===selected?'selected':''}>${esc(p.name)} · ${esc(p.sku)}</option>`).join('')}</select></label>
        <div class="two">${qtyField('Quantity','quantity',1,1,10000)}${field('Due date','due',`type="date" min="${state.today}" value="${state.today}" required`)}</div><div id="preview"></div>
        <small>Planning does not reserve stock. Availability is checked again at start.</small>`,
        back+submit('Create order'),d=>['plan',{product:Number(d.product),quantity:Number(d.quantity),due:d.due},orderDetail]);
    const refresh=()=>{
        const p=items[$('[name=product]').value], count=Number($('[name=quantity]').value);
        $('#preview').innerHTML=notice(`Capacity now <b>${fmt(p.capacity)} units</b> · Batch cost <b>${money(count*p.unit_cost)}</b>${count>p.capacity?'<br>Additional materials needed before production.':''}`,count>p.capacity?'warn':'good');
    };
    $('#modal form').oninput=refresh;
    refresh();
}


function createItem(product=false) {
    if(product&&!materials.length) return dialog('Add a material first',notice('Each product needs at least one component.'),back+button('Add material','material','','primary'));
    const base=field('Name','name','required maxlength="56"')+`<div class="two">${field('Unique SKU','sku','required maxlength="22" placeholder="e.g. LMP-01"')}${field(product?'Labour per unit (₹)':'Unit cost (₹)','cost','type="number" step=".01" min="0" max="999999.99" required value="0"')}</div>`;
    const body=base+(product?
        `<div class="between"><h3>Materials per unit</h3>${button('Add row','row','','tiny','plus')}</div><div class="recipe"></div>`:
        `<div class="two">${qtyField('Opening stock','opening',0,0)}${qtyField('Reorder level','minimum',0,0)}</div>`);
    dialog(product?'New product':'Add material',body+notice('The catalogue uses fixed prices and recipes. Use a new SKU for revisions.'),back+submit(product?'Save product':'Save material'),d=>{
        if(product){
            const parts=Array.from(document.querySelectorAll('.recipe .flex'),row=>({id:Number(row.querySelector('select').value),units:Number(row.querySelector('input').value)}));
            return ['product',{...d,parts},bomDetail];
        }
        return ['material',{...d,opening:Number(d.opening),minimum:Number(d.minimum)},()=>flash('Material added.')];
    });
    if(product) addLine();
}
function addLine() {
    const selected=Array.from(document.querySelectorAll('.recipe select'),x=>Number(x.value));
    const next=materials.find(p=>!selected.includes(p.id));
    if(!next||selected.length>=40) return;
    $('.recipe').insertAdjacentHTML('beforeend',`<div class="flex"><select aria-label="Material" required>${materials.map(m=>`<option value="${m.id}" ${m.id===next.id?'selected':''}>${esc(m.sku)} · ${esc(m.name)}</option>`).join('')}</select><input type="number" min="1" max="10000" value="1" aria-label="Pieces per unit" required><button type="button" aria-label="Remove row" class="tool" data-do="remove">${icon('close')}</button></div>`);
    syncRows();
}
function syncRows() {
    const n=$('.recipe').children.length;
    $('[data-do=row]').disabled=n>=Math.min(40,materials.length);
    document.querySelectorAll('[data-do=remove]').forEach(b=>b.disabled=n<2);
}
function bomDetail(id) {
    const p=items[id];
    dialog('Bill of materials',`<div><h2>${esc(p.name)}</h2><p>${esc(p.sku)} · ${fmt(p.balance)} finished units</p></div>
        ${table(['Part','Pieces','Unit cost','Subtotal'],p.parts.map(l=>`<tr><td class="wrap">${esc(l.name)}</td><td>${fmt(l.units)}</td><td>${money(l.cost)}</td><td>${money(l.cost*l.units)}</td></tr>`).join(''),false)}
        <p>Materials ${money(p.unit_cost-p.cost)} &nbsp; + &nbsp; Labour ${money(p.cost)}</p>
        <div class="two">${fact('Cost per unit',money(p.unit_cost))}${fact('Can build now',fmt(p.capacity))}</div>`,
        back+button('New work order','plan',id,'primary','plus'));
}
function guide() {
    const example=state.orders.find(o=>o.id===1042&&items[o.product].sku==='TL-12');
    dialog('Demo guide',`<h2>Build a batch of 10 task lights</h2><p>Can the workshop meet the order with the parts on hand?</p>
        <ol class="steps"><li>Open <b>WO-1042</b>. The order needs 10 housings. Only 6 are available in a fresh sample.</li>
        <li>Choose <b>Receive stock</b> and confirm the 4 missing housings. The order becomes ready.</li>
        <li>Choose <b>Start production</b>. The workshop issues the materials for all 10 lights.</li>
        <li>Enter <b>1</b> rejected unit and <b>Flicker</b> as the reason. Choose <b>Finish order</b>.</li>
        <li>Expect 9 passed units, 90% yield and ₹366.67 per good light. Open <b>View stock entries</b> to check the movements.</li></ol>
        ${notice('To repeat the example from the beginning, stop the server and run python app.py --demo. This uses temporary data.')}`,
        back+(example?button('Open WO-1042','order',1042,'primary'):''));
}
document.addEventListener('click',async event=>{
    const target=event.target.closest('[data-do]');
    if(event.target.closest('#sidebar a')) document.body.classList.remove('menu');
    if(!target||busy)return;
    const id=Number(target.dataset.id);
    switch(target.dataset.do){
        case 'close':modal.close();break;
        case 'menu':document.body.classList.toggle('menu');break;
        case 'guide':document.body.classList.remove('menu');guide();break;
        case 'refresh':await init();break;
        case 'order':orderDetail(id);break;
        case 'bom':bomDetail(id);break;
        case 'plan':createPlan(id);break;
        case 'material':createItem();break;
        case 'product':createItem(true);break;
        case 'row':addLine();break;
        case 'remove':target.parentNode.remove();syncRows();break;
        case 'receive':transfer(id);break;
        case 'dispatch':transfer(id,false);break;
        case 'short':{
            const o=state.orders.find(o=>o.id===id);
            const part=items[o.product].parts.find(p=>p.units*o.quantity>p.balance);
            transfer(part.id,true,id,part.units*o.quantity-part.balance);
            break;
        }
        case 'cancel':
            dialog('Cancel WO-'+id+'?',notice('This closes the planned order permanently. No material has been issued.','warn'),
                button('Go back','order',id)+submit('Confirm cancellation'),()=>['cancel',{id},()=>flash('Order cancelled.')]);break;
        case 'trace':
            modal.close();location.hash='ledger';
            if(view==='ledger') traceOrder(id);
            else window.addEventListener('hashchange',()=>traceOrder(id),{once:true});
            break;
    }
});
function traceOrder(id){
    $('#search').value='WO-'+id;$('#filter').value='';filterResults();
}
modal.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
window.addEventListener('hashchange',()=>{if(state){layout();window.scrollTo(0,0)}});
async function init() {
    try {await load();layout()}
    catch(e) {
        console.error(e);
        page.innerHTML=`<div class="panel empty">Could not load Workcell. Check the Python window and local address.<br><br>${button('Try again','refresh')}</div>`;
    }
}
init();

