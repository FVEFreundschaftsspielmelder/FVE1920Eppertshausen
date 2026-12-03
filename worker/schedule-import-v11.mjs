import { wallMinute } from './schedule-v11.mjs';

// Text from a permitted export: no automated third-party login or scraping.
export function parseCsv(text, delimiter=';'){
  if(typeof text!=='string'||text.length>2_000_000||![';',',','\t'].includes(delimiter))throw Error('Ungültige CSV-Datei');
  text=text.replace(/^\uFEFF/,'');
  const rows=[];let row=[],cell='',quoted=false,closed=false;
  const cellDone=()=>{row.push(cell.trim());cell='';closed=false;};
  const rowDone=()=>{cellDone();if(row.some(Boolean))rows.push(row);row=[];};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"'){quoted=false;closed=true;}else cell+=c;continue;}
    if(c==='"'&&!cell&&!closed){quoted=true;continue;}
    if(c===delimiter){cellDone();continue;}
    if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;rowDone();continue;}
    if(closed&&c.trim())throw Error('Unerwartetes Zeichen nach Anführungszeichen');
    cell+=c;
  }
  if(quoted)throw Error('Nicht geschlossenes Anführungszeichen');
  if(cell||row.length)rowDone();
  if(!rows.length)throw Error('Keine Daten gefunden');
  const headers=rows.shift();
  if(headers.some(x=>!x)||new Set(headers).size!==headers.length)throw Error('Nicht eindeutige Spaltenüberschriften');
  return {headers,rows};
}
function dateFormat(value){const p=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);return p?`${p[3]}-${p[2]}-${p[1]}`:value;}
function timeFormat(value){const p=/^(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*Uhr)?$/i.exec(value);return p?`${p[1].padStart(2,'0')}:${p[2]}`:value;}

// A human reviews the column mapping and location aliases before committing.
export function previewImport(parsed,mapping,settings){
  const required=['officialId','date','time','team','opponent','home'];
  for(const name of required)if(!parsed.headers.includes(mapping[name]))throw Error('Spalte fehlt: '+name);
  const games=[],errors=[],seen=new Set();
  for(const [i,row] of parsed.rows.entries()){
    const get=key=>row[parsed.headers.indexOf(mapping[key])]||'';
    const id=get('officialId'),date=dateFormat(get('date')),time=timeFormat(get('time'));
    const side=get('home').toLowerCase();
    let home=['h','heim','heimspiel','home','ja','1'].includes(side)?true:['a','auswärts','auswaerts','auswärtsspiel','away','nein','0'].includes(side)?false:null;
    if(row.length!==parsed.headers.length||!id||id.length>120||seen.has(id)||wallMinute(date,time)===null||!get('team')||!get('opponent')||home===null){errors.push({row:i+2,message:'Fehlende, doppelte oder nicht eindeutig zuordenbare Spieldaten'});continue;}
    seen.add(id);
    const venue=get('venue'),resourceId=settings.locationAliases?.[venue]||null;
    const rawCompetition=get('competition').toLowerCase();
    const competitionType=/^(me|liga)$|meisterschaft|kreisliga|kreisklasse|gruppenliga|hessenliga|verbandsliga/.test(rawCompetition)?'league':/^(fs)$|freundschaft/.test(rawCompetition)?'friendly':/^(po)$|pokal/.test(rawCompetition)?'cup':/^(tu)$|turnier|festival/.test(rawCompetition)?'tournament':rawCompetition?'other':'unknown';
    const rawStatus=get('status').toLowerCase();
    const status=/abgesagt|ausgefallen|abgesetzt|annulliert|cancelled/.test(rawStatus)?'cancelled':/verlegt|postponed/.test(rawStatus)?'postponed':'scheduled';
    games.push({officialId:id,source:'official-export',date,time,team:get('team'),opponent:get('opponent'),home,venue,resourceId,status,competitionType});
  }
  return {games,errors,unassigned:games.filter(m=>m.home&&!m.resourceId).length};
}

// Match by official ID, never by team name or kickoff. A missing row is not a cancellation.
export function reconcileSchedule(previous,incoming){
  const byId=new Map(previous.filter(g=>g.officialId).map(g=>[g.officialId,g]));
  const changes=[];
  for(const game of incoming){
    const old=byId.get(game.officialId);
    if(!old)changes.push({type:'new',game});
    else if(old.status!==game.status||old.date!==game.date||old.time!==game.time||old.venue!==game.venue||old.resourceId!==game.resourceId||old.team!==game.team||old.opponent!==game.opponent||old.home!==game.home||old.competitionType!==game.competitionType)changes.push({type:'updated',game,previous:old});
    byId.set(game.officialId,{...game,id:game.officialId});
  }
  return {games:[...byId.values()],changes};
}
