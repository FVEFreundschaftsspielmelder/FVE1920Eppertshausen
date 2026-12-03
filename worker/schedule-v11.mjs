// Calendar and pitch occupancy foundation. Dates are Europe/Berlin civil times.
// Every physical area is represented by one unit; a full pitch uses all units.
const DAY = 1440;
const MOOT = new Set(['cancelled','postponed','deleted']);
const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

export const DEFAULT_PROFILES = Object.freeze({
  A: {play:90,break:10,before:0,after:15},
  B: {play:80,break:10,before:0,after:15},
  C: {play:70,break:10,before:0,after:15},
  D: {play:60,break:10,before:0,after:15},
  E: {play:50,break:10,before:0,after:15},
  SENIOR: {play:90,break:15,before:0,after:15},
  F:null, G:null
});

export function wallMinute(date,time){
  const d=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date||'');
  const t=/^(\d{2}):(\d{2})$/.exec(time||'');
  if(!d||!t)return null;
  const [y,m,day]=d.slice(1).map(Number),[hour,minute]=t.slice(1).map(Number);
  if(!int(y,2000,2100)||!int(m,1,12)||!int(day,1,31)||!int(hour,0,23)||!int(minute,0,59))return null;
  const stamp=Date.UTC(y,m-1,day)/60000;
  const check=new Date(stamp*60000);
  if(check.getUTCMonth()!==m-1||check.getUTCDate()!==day)return null;
  return stamp+hour*60+minute;
}
export function fromWall(minute){
  const iso=new Date(minute*60000).toISOString();
  return {date:iso.slice(0,10),time:iso.slice(11,16)};
}
function profileKey(team){
  if(/^[A-G](?:\d|[-\s]|$)/i.test(team||''))return team[0].toUpperCase();
  if(/^(?:1[AB]$|AH$|alte herren|senior|herren|[123]\.\s*mannschaft)/i.test(team||''))return 'SENIOR';
  return null;
}
export function durationFor(match,settings){
  const key=match.profile||profileKey(match.team);
  const p=match.duration||settings.profiles?.[key];
  if(!p||!int(p.play,1,600)||!int(p.break,0,120)||!int(p.before,0,180)||!int(p.after,0,180))return null;
  return {...p,total:p.play+p.break+p.before+p.after};
}
function invalidResourceReason(match,settings){
  const key=match.profile||profileKey(match.team);
  const rule=settings.resourceRules?.find(r=>r.profile===key&&r.competitionTypes.includes(match.competitionType));
  if(!rule||rule.allowedResourceIds.includes(match.resourceId))return null;
  if(match.exceptionApproved===true&&rule.exceptionResourceIds?.includes(match.resourceId))return null;
  return rule.reason;
}
function interval(match,settings){
  if(invalidResourceReason(match,settings))return null;
  const duration=durationFor(match,settings),kickoff=wallMinute(match.date,match.time);
  const resource=settings.resources?.find(r=>r.id===match.resourceId);
  if(!duration||kickoff===null||!resource||!Array.isArray(resource.units)||!resource.units.length)return null;
  return {start:kickoff-duration.before,end:kickoff+duration.play+duration.break+duration.after,resource,duration,kickoff};
}
const intersects=(a,b)=>a.some(x=>b.includes(x));
const overlaps=(a,b)=>a.start<b.end&&b.start<a.end;
const effective=m=>m.home===true&&!MOOT.has(m.status)&&!m.deleted_at;


/** Expand recurring training in the requested date range, using local civil dates.
 * Real training rules are loaded only from the protected database.
 */
export function expandTrainingSlots(rules,from,to,exceptions=[]){
  const first=wallMinute(from,'00:00'),last=wallMinute(to,'00:00');
  if(first===null||last===null||last<first||last-first>31*DAY)return [];
  const out=[];
  for(let day=first;day<=last;day+=DAY){
    const date=fromWall(day).date,weekday=(new Date(day*60000).getUTCDay()+6)%7+1;
    for(const rule of rules||[]){
      if(rule.enabled===false||rule.weekday!==weekday||rule.validFrom&&date<rule.validFrom||rule.validTo&&date>rule.validTo)continue;
      const ex=exceptions.find(x=>x.ruleId===rule.id&&x.date===date);
      if(ex?.cancelled)continue;
      const start=ex?.start||rule.start,end=ex?.end||rule.end;
      const fromMinute=wallMinute(date,start),toMinute=wallMinute(date,end);
      if(fromMinute===null||toMinute===null||toMinute<=fromMinute)continue;
      out.push({id:'training:'+rule.id+':'+date,kind:'training',date,time:start,team:rule.team,opponent:'Training',home:true,status:'scheduled',resourceId:ex?.resourceId??rule.resourceId,venue:rule.venue,allocationNote:rule.allocationNote,endTime:end,duration:{play:toMinute-fromMinute,break:0,before:0,after:0}});
    }
  }
  return out;
}

// Match records without a known resource/time cannot be silently treated as free.
export function checkOccupancy(candidate,matches,settings){
  if(candidate.home!==true)return {state:'away',conflicts:[],unresolved:[]};
  const selectedResource=settings.resources?.find(r=>r.id===candidate.resourceId);
  if(selectedResource?.enabled===false)return {state:'unavailable',reason:'Dieser Platz ist nicht freigegeben',conflicts:[],unresolved:[]};
  const mismatch=invalidResourceReason(candidate,settings);
  if(mismatch)return {state:'unavailable',reason:mismatch,conflicts:[],unresolved:[]};
  const candidateSlot=interval(candidate,settings);
  if(!candidateSlot)return {state:'incomplete',reason:'Spielzeit oder Platz nicht konfiguriert',conflicts:[],unresolved:[]};
  const startDate=fromWall(candidateSlot.start-DAY).date,endDate=fromWall(candidateSlot.end+7*DAY).date;
  const recurring=expandTrainingSlots(settings.trainingRules,startDate,endDate,settings.trainingExceptions);
  const relevant=[...matches,...recurring].filter(m=>effective(m)&&(!candidate.id||m.id!==candidate.id)&&(!candidate.officialId||m.officialId!==candidate.officialId));
  const occupied=[],unresolved=[];
  for(const match of relevant){
    const slot=interval(match,settings);
    if(slot){if(intersects(slot.resource.units,candidateSlot.resource.units))occupied.push({match,slot});}
    else {
      const start=wallMinute(match.date,'00:00');
      if(start===null||candidateSlot.start<start+DAY&&start<candidateSlot.end)unresolved.push(match);
    }
  }
  const conflicts=occupied.filter(x=>overlaps(candidateSlot,x.slot)).map(x=>({match:x.match,from:fromWall(x.slot.start),to:fromWall(x.slot.end),resource:x.slot.resource.label}));
  let next=null;
  if(conflicts.length){
    let start=candidateSlot.start;
    for(let i=0;i<=occupied.length;i++){
      const end=start+candidateSlot.duration.total;
      const collisions=occupied.filter(x=>overlaps({start,end},x.slot));
      if(!collisions.length){next=fromWall(start+candidateSlot.duration.before);break;}
      start=Math.max(...collisions.map(x=>x.slot.end));
    }
  }
  return {state:conflicts.length?'conflict':unresolved.length?'incomplete':'free',conflicts,unresolved,next:unresolved.length?null:next,occupancy:{from:fromWall(candidateSlot.start),to:fromWall(candidateSlot.end)}};
}

// Opt-in morning notification content. The transport is deliberately separate.
export function dailyHomeSummary(matches,date){
  const seen=new Set(),games=matches.filter(m=>effective(m)&&m.kind!=='training'&&m.date===date&&m.status!=='open'&&m.status!=='forwarded'&&wallMinute(m.date,m.time)!==null).filter(m=>{
    const id=m.officialId||m.id;if(id&&seen.has(id))return false;if(id)seen.add(id);return true;
  }).sort((a,b)=>a.time.localeCompare(b.time));
  return {title:'⚽ Heute spielt der FVE!',body:games.map(m=>`${m.time} Uhr – ${m.team} gegen ${m.opponent}`).join('\n'),count:games.length};
}
