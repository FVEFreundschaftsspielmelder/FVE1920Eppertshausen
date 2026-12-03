/* Presentation only: existing import, date and occupancy logic remain authoritative. */
window.createCalendarUI=function({day,resources,onChange,trainingFor}){
  const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
  const date=d=>new Date(d+'T12:00:00Z');
  const iso=d=>d.toISOString().slice(0,10);
  const add=(d,n)=>{const x=date(d);x.setUTCDate(x.getUTCDate()+n);return iso(x);};
  const monday=d=>add(d,-((date(d).getUTCDay()+6)%7));
  const fmt=(d,opts)=>new Intl.DateTimeFormat('de-DE',{...opts,timeZone:'UTC'}).format(date(d));
  const short=d=>fmt(d,{day:'numeric',month:'short'});
  const first=day.closest('.card'), heading=first.querySelector('h2'), lanes=document.getElementById('lanes'), summary=document.getElementById('summary');
  const title=el('div','cal-title'), toolbar=el('div','cal-toolbar'), nav=el('div','cal-nav'), tabs=el('div','cal-tabs'), range=el('span','cal-range'), filter=el('select');filter.setAttribute('aria-label','Mannschaft filtern');
  let mode=matchMedia('(max-width:720px)').matches?'list':'week';
  const button=(label,fn)=>{const b=el('button','',label);b.type='button';b.onclick=fn;return b;};
  function navigate(n){if(mode==='month'){const d=date(day.value);d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);day.value=iso(d);}else day.value=add(day.value,n*7);onChange();}
  const prev=button('‹',()=>navigate(-1)), next=button('›',()=>navigate(1));prev.setAttribute('aria-label','Vorheriger Zeitraum');next.setAttribute('aria-label','Nächster Zeitraum');nav.append(prev,range,next);
  const modeButtons={};for(const [key,label] of [['week','Woche'],['month','Monat'],['list','Liste']]){const b=button(label,()=>{mode=key;onChange();});modeButtons[key]=b;tabs.append(b);}
  filter.onchange=onChange;toolbar.append(nav,tabs,filter);heading.before(title);title.append(heading,toolbar);
  const legend=el('div','cal-legend');for(const [label,color] of [['Heimspiel','#d73104'],['Training','#c49b32'],['Auswärts','#627c94'],['Absage','#d73104']]){const x=el('span','',label);x.style.setProperty('--key',color);legend.append(x);}
  const grid=el('div','cal-grid');title.after(legend,grid);
  const occupancy=el('section','card');occupancy.id='platzbelegung';occupancy.append(el('h2','','Platzbelegung'));const dateRow=el('div','calendar-date');dateRow.append(first.querySelector('label[for="day"]'),day);occupancy.append(dateRow,summary);const pitchCards=el('div','pitch-cards');occupancy.append(pitchCards,lanes,first.querySelector('p.sub'));first.after(occupancy);
  const back=el('a','calendar-home','Startseite');back.href='index.html';document.querySelector('header').append(back);
  const kind=g=>g.status==='cancelled'?'cancelled':g.status==='postponed'?'postponed':g.kind==='training'?'training':g.home?'home':'away';
  const labels={cancelled:'ABSAGE',postponed:'VERLEGT',training:'TRAINING',home:'HEIMSPIEL',away:'AUSWÄRTS'};
  const sorted=(a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time);
  function render(games){
    if(!day.value)return;
    const ref=day.value,month=ref.slice(0,7),monthStart=month+'-01',start=mode==='month'?monday(monthStart):monday(ref);
    const last=date(monthStart);last.setUTCMonth(last.getUTCMonth()+1);last.setUTCDate(0);const monthEnd=iso(last),end=mode==='month'?add(monday(monthEnd),6):add(start,6);
    const days=[];for(let d=start;d<=end;d=add(d,1))days.push(d);
    const training=trainingFor(start,end),all=[...games,...training].sort(sorted),old=filter.value;
    filter.replaceChildren(new Option('Alle Teams',''));for(const t of [...new Set(all.map(g=>g.team))].sort())filter.append(new Option(t,t));if([...filter.options].some(o=>o.value===old))filter.value=old;
    range.textContent=mode==='month'?fmt(ref,{month:'long',year:'numeric'}):short(start)+' – '+short(end);
    for(const [key,b] of Object.entries(modeButtons))b.setAttribute('aria-pressed',String(key===mode));
    grid.className=mode==='list'?'cal-list':'cal-grid'+(mode==='month'?' month':'');grid.replaceChildren();
    for(const d of days){const ev=all.filter(g=>g.date===d&&(!filter.value||g.team===filter.value));if(mode==='list'&&!ev.length&&d!==ref)continue;const col=el('section','cal-day'+(mode==='month'&&!d.startsWith(month)?' outside':''));const btn=button(fmt(d,{weekday:mode==='month'?'short':'long',day:'numeric',month:'numeric'}),()=>{day.value=d;onChange();});btn.className='cal-day-heading'+(d===ref?' selected':'');col.append(btn);for(const g of ev){const k=kind(g),c=button('',()=>{day.value=d;onChange();document.getElementById('platzbelegung').scrollIntoView({block:'start'});});c.className='cal-event '+k;c.append(el('span','',labels[k]),el('strong','',g.team),el('small','',g.time+(g.kind==='training'?'–'+(g.endTime||'')+' · '+(g.venue||'Teilfläche offen'):' · '+g.opponent)));col.append(c);}if(mode==='list'&&!ev.length)col.append(el('p','cal-footnote','Keine Termine im geladenen Zeitraum.'));grid.append(col);}
    pitchCards.replaceChildren();const dayEvents=all.filter(g=>g.date===ref&&g.home&&!['cancelled','postponed'].includes(g.status));
    const unresolved=dayEvents.filter(g=>!resources.some(r=>r.id===g.resourceId));
    if(unresolved.length){const c=el('div','pitch-card');c.append(el('strong','','Teilfläche offen'));for(const g of unresolved)c.append(el('span','pitch-tag '+kind(g),g.time+(g.endTime?'–'+g.endTime:'')+' · '+g.team+' · '+(g.venue||'Platz ungeklärt')));pitchCards.append(c);}
    for(const [units,title] of [[['kunstrasen-haelfte-1'],'Kunstrasen vorne'],[['kunstrasen-haelfte-2'],'Kunstrasen hinten'],[['kleinfeld-1'],'Handballfeld vorne'],[['kleinfeld-2'],'Handballfeld hinten'],[['rasen'],'Rasen']]){const c=el('div','pitch-card');c.append(el('span','pitch-icon','▣'),el('strong','',title));const matches=dayEvents.filter(g=>resources.find(r=>r.id===g.resourceId)?.units.some(u=>units.includes(u)));if(!matches.length)c.append(el('p','',title==='Rasen'?'Gesperrt':'Keine Belegung im geladenen Plan'));else for(const g of matches){c.append(el('span','pitch-tag '+kind(g),g.time+(g.endTime?'–'+g.endTime:'')+' · '+g.team+(g.kind==='training'?' Training':'')));if(g.allocationNote)c.append(el('p','',g.allocationNote));}pitchCards.append(c);}
  }
  return {render};
};
