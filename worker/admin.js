// FVE MatchCenter – protected admin API. No credentials in this file.
const STATUSES = ["open", "forwarded", "confirmed", "cancelled"];
const encoder = new TextEncoder();
const json = (data, status = 200, origin = null) => new Response(JSON.stringify(data), {
  status, headers: {"Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store", "Vary":"Origin",
    ...(origin ? {"Access-Control-Allow-Origin":origin} : {})}
});
async function digest(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))), b => b.toString(16).padStart(2,"0")).join("");
}
async function body(request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") throw new Error("JSON erforderlich");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Keine Daten");
  const decoder = new TextDecoder("utf-8",{fatal:true});
  let text = "", size = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) { await reader.cancel(); throw new Error("Zu groß"); }
      text += decoder.decode(value,{stream:true});
    }
    const data = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Ungültig");
    return data;
  } finally { reader.releaseLock(); }
}
function constantEqual(a,b) {
  let diff = a.length ^ b.length;
  for(let i=0;i<Math.max(a.length,b.length);i++) diff |= (a.charCodeAt(i)||0) ^ (b.charCodeAt(i)||0);
  return diff === 0;
}
async function session(request,env) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("Authorization")||"");
  if (!match) return null;
  const hash = await digest(match[1]);
  const row = await env.DB.prepare("SELECT token_hash FROM admin_sessions WHERE token_hash=? AND expires_at>?").bind(hash,Date.now()).first();
  return row ? hash : null;
}
async function trainerSession(request,env) {
  const match=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("Authorization")||"");
  if(!match)return null;
  const hash=await digest(match[1]);
  const row=await env.DB.prepare("SELECT token_hash FROM trainer_directory_sessions WHERE token_hash=? AND expires_at>?").bind(hash,Date.now()).first();
  return row?hash:null;
}
const directoryTeams=["Minikicker","G1","F1","E1","E2","D1","D2","C1","B1","A1","1A","1B","AH"];
async function directoryRoute(request,env,origin,url){
  if(!env.DB||!env.TRAINER_DIRECTORY_PASSWORD)return json({error:"Trainerportal noch nicht eingerichtet"},503,origin);
  const path=url.pathname,method=request.method;
  if(path==="/admin/trainer-directory/login"&&method==="POST"){
    const ip=request.headers.get("CF-Connecting-IP");
    if(!ip||!env.MAIL_RATE_LIMITER)return json({error:"Dienst nicht verfügbar"},503,origin);
    if(!(await env.MAIL_RATE_LIMITER.limit({key:"trainer-directory-login:"+ip})).success)return json({error:"Bitte später erneut versuchen"},429,origin);
    let data;try{data=await body(request);}catch{return json({error:"Ungültige Anfrage"},400,origin);}
    const password=typeof data.password==="string"&&data.password.length<=1024?data.password:"";
    if(!password||!constantEqual(await digest(password),await digest(env.TRAINER_DIRECTORY_PASSWORD)))return json({error:"Anmeldung fehlgeschlagen"},401,origin);
    const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
    const expires=Date.now()+30*60*1000;
    await env.DB.batch([env.DB.prepare("DELETE FROM trainer_directory_sessions WHERE expires_at<=?").bind(Date.now()),env.DB.prepare("INSERT INTO trainer_directory_sessions(token_hash,expires_at) VALUES (?,?)").bind(await digest(token),expires)]);
    return json({token,expires},200,origin);
  }
  const admin=env.ADMIN_PASSWORD?await session(request,env):null;
  const trainer=admin?null:await trainerSession(request,env);
  if(!admin&&!trainer)return json({error:"Anmeldung erforderlich"},401,origin);
  if(path==="/admin/trainer-directory/logout"&&method==="POST"){
    await env.DB.prepare(admin?"DELETE FROM admin_sessions WHERE token_hash=?":"DELETE FROM trainer_directory_sessions WHERE token_hash=?").bind(admin||trainer).run();return json({ok:true},200,origin);
  }
  if(path==="/admin/trainer-directory"&&method==="GET"){
    const {results}=await env.DB.prepare("SELECT id,team,name,role,phone,email FROM trainer_directory_contacts ORDER BY team,role,name").all();
    return json({contacts:results,canEdit:!!admin},200,origin);
  }
  if(path==="/admin/trainer-directory"&&method==="POST"){
    if(!admin)return json({error:"Keine Berechtigung"},403,origin);
    let data;try{data=await body(request);}catch{return json({error:"Ungültige Anfrage"},400,origin);}
    const {team,name,role,phone,email,id}=data;
    if(!directoryTeams.includes(team)||typeof name!=="string"||!name.trim()||name.length>120||!["Trainer","Co-Trainer","Ansprechpartner"].includes(role)||typeof phone!=="string"||phone.length>40||(phone&&!/^[+0-9 ()/.-]+$/.test(phone))||typeof email!=="string"||email.length>254||(email&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))||(id!==undefined&&!/^[a-f0-9-]{36}$/.test(id)))return json({error:"Ungültige Kontaktdaten"},400,origin);
    if(id){const result=await env.DB.prepare("UPDATE trainer_directory_contacts SET team=?,name=?,role=?,phone=?,email=? WHERE id=?").bind(team,name.trim(),role,phone.trim(),email.trim(),id).run();if(result.meta.changes!==1)return json({error:"Kontakt nicht gefunden"},404,origin);}
    else await env.DB.prepare("INSERT INTO trainer_directory_contacts(id,team,name,role,phone,email) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(),team,name.trim(),role,phone.trim(),email.trim()).run();
    return json({ok:true},200,origin);
  }
  return json({error:"Nicht gefunden"},404,origin);
}
function filters(url) {
  const p = url.searchParams, where = [], values = [];
  if (p.get("view")==="trash") where.push("deleted_at IS NOT NULL");
  else if (p.get("view")==="archive") where.push("deleted_at IS NULL AND archived_at IS NOT NULL");
  else where.push("deleted_at IS NULL AND archived_at IS NULL");
  const year = p.get("year");
  if (year) { if (!/^\d{4}$/.test(year)) throw new Error("Jahr"); where.push("substr(match_date,1,4)=?"); values.push(year); }
  const team = p.get("team");
  if(team) { if(team.length>120) throw new Error("Mannschaft"); where.push("team=?"); values.push(team); }
  const status = p.get("status");
  if(status) { if(!STATUSES.includes(status)) throw new Error("Status"); where.push("status=?"); values.push(status); }
  const search = p.get("q");
  if(search) { if(search.length>200) throw new Error("Suche"); where.push("(instr(lower(opponent),lower(?))>0 OR instr(lower(team),lower(?))>0 OR instr(lower(id),lower(?))>0)"); values.push(search,search,search); }
  return {where:where.join(" AND "),values};
}
function csvCell(value) {
  let s = String(value ?? "");
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"','""') + '"';
}
async function route(request,env,origin,url) {
  const path = url.pathname, method = request.method;
  if(path==="/admin/trainer-directory"||path.startsWith("/admin/trainer-directory/"))return directoryRoute(request,env,origin,url);
  if(path==="/admin/login" && method==="POST") {
    const ip = request.headers.get("CF-Connecting-IP");
    if(!ip || !env.MAIL_RATE_LIMITER || !env.ADMIN_PASSWORD || !env.DB) return json({error:"Dienst nicht verfügbar"},503,origin);
    const rate = await env.MAIL_RATE_LIMITER.limit({key:"admin-login:"+ip});
    if(!rate.success) return json({error:"Bitte später erneut versuchen"},429,origin);
    let data; try { data=await body(request); } catch { return json({error:"Ungültige Anfrage"},400,origin); }
    const password=typeof data.password==="string" && data.password.length<=1024 ? data.password : "";
    if(!password || !constantEqual(await digest(password),await digest(env.ADMIN_PASSWORD))) return json({error:"Anmeldung fehlgeschlagen"},401,origin);
    const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
    const expires=Date.now()+30*60*1000;
    await env.DB.batch([
      env.DB.prepare("DELETE FROM admin_sessions WHERE expires_at<=?").bind(Date.now()),
      env.DB.prepare("INSERT INTO admin_sessions(token_hash,expires_at) VALUES (?,?)").bind(await digest(token),expires)
    ]);
    return json({token,expires},200,origin);
  }
  if(!env.DB || !env.ADMIN_PASSWORD) return json({error:"Dienst nicht verfügbar"},503,origin);
  const auth=await session(request,env);
  if(!auth) return json({error:"Anmeldung erforderlich"},401,origin);
  if(path==="/admin/logout" && method==="POST") {
    await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(auth).run();
    return json({ok:true},200,origin);
  }
  if(path==="/admin/reports" && method==="GET") {
    let f; try {f=filters(url);} catch {return json({error:"Ungültige Filter"},400,origin);}
    const page=Number(url.searchParams.get("page")||1);
    if(!Number.isSafeInteger(page)||page<1||page>10000) return json({error:"Ungültige Seite"},400,origin);
    const {results}=await env.DB.prepare("SELECT * FROM reports WHERE "+f.where+" ORDER BY created_at DESC,id DESC LIMIT 50 OFFSET ?").bind(...f.values,(page-1)*50).all();
    const count=await env.DB.prepare("SELECT COUNT(*) AS count FROM reports WHERE "+f.where).bind(...f.values).first();
    return json({reports:results,total:count.count,page,pageSize:50},200,origin);
  }
  if(path==="/admin/statistics" && method==="GET") {
    let f; try{f=filters(url);}catch{return json({error:"Ungültige Filter"},400,origin);}
    const {results}=await env.DB.prepare("SELECT substr(match_date,1,4) AS year,team,status,COUNT(*) AS count FROM reports WHERE "+f.where+" GROUP BY year,team,status ORDER BY year DESC,team").bind(...f.values).all();
    return json({groups:results},200,origin);
  }
  if(path==="/admin/export" && method==="GET") {
    let f; try{f=filters(url);}catch{return json({error:"Ungültige Filter"},400,origin);}
    const {results}=await env.DB.prepare("SELECT * FROM reports WHERE "+f.where+" ORDER BY created_at DESC LIMIT 10001").bind(...f.values).all();
    if(results.length>10000) return json({error:"Bitte Export eingrenzen"},400,origin);
    const columns=["id","team","opponent","match_date","match_time","venue","match_type","players","class_leader","remarks","internal_notes","status","created_at","updated_at","forwarded_at","confirmed_at","archived_at","deleted_at"];
    const csv="\uFEFF"+columns.map(csvCell).join(";")+"\r\n"+results.map(row=>columns.map(c=>csvCell(row[c])).join(";")).join("\r\n");
    return new Response(csv,{headers:{"Content-Type":"text/csv; charset=utf-8","Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Origin":origin,"Content-Disposition":"attachment; filename=FVE-Spielmeldungen.csv"}});
  }
  const match=/^\/admin\/reports\/([a-f0-9-]{36})(\/history)?$/.exec(path);
  if(match && method==="GET" && match[2]) {
    const {results}=await env.DB.prepare("SELECT old_status,new_status,changed_at FROM report_status_history WHERE report_id=? ORDER BY id DESC").bind(match[1]).all();
    return json({history:results},200,origin);
  }
  if(match && method==="PATCH" && !match[2]) {
    let data; try{data=await body(request);}catch{return json({error:"Ungültige Anfrage"},400,origin);}
    const id=match[1];
    const current=await env.DB.prepare("SELECT * FROM reports WHERE id=?").bind(id).first();
    if(!current) return json({error:"Meldung nicht gefunden"},404,origin);
    const allowed=["status","notes","action","updated_at"];
    if(Object.keys(data).some(k=>!allowed.includes(k)) || data.updated_at!==current.updated_at) return json({error:"Bitte Meldung neu laden"},409,origin);
    const status=data.status??current.status, notes=data.notes??current.internal_notes;
    if(!STATUSES.includes(status)||typeof notes!=="string"||notes.length>4000) return json({error:"Ungültige Daten"},400,origin);
    const action=data.action??null;
    if(action!==null&&!["archive","unarchive","trash","restore"].includes(action)) return json({error:"Ungültige Aktion"},400,origin);
    if(current.deleted_at && action!=="restore") return json({error:"Meldung zuerst wiederherstellen"},409,origin);
    const now=new Date().toISOString();
    const archived=action==="archive"?now:action==="unarchive"?null:current.archived_at;
    const deleted=action==="trash"?now:action==="restore"?null:current.deleted_at;
    const update=env.DB.prepare("UPDATE reports SET status=?,internal_notes=?,archived_at=?,deleted_at=?,updated_at=?,forwarded_at=CASE WHEN ?='forwarded' AND status<>? THEN ? ELSE forwarded_at END,confirmed_at=CASE WHEN ?='confirmed' AND status<>? THEN ? ELSE confirmed_at END WHERE id=? AND updated_at=?").bind(status,notes,archived,deleted,now,status,status,now,status,status,now,id,current.updated_at);
    const history=env.DB.prepare("INSERT INTO report_status_history(report_id,old_status,new_status,changed_at) SELECT ?,?,?,? WHERE changes()=1 AND ?<>?").bind(id,current.status,status,now,current.status,status);
    const result=await env.DB.batch([update,history]);
    if(result[0].meta.changes!==1) return json({error:"Bitte Meldung neu laden"},409,origin);
    return json({ok:true},200,origin);
  }
  return json({error:"Nicht gefunden"},404,origin);
}
export async function handleAdmin(request,env) {
  const origin=request.headers.get("Origin");
  if(origin!==env.SITE_ORIGIN) return json({error:"Unzulässige Herkunft"},403);
  if(request.method==="OPTIONS") return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"GET, POST, PATCH, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization","Vary":"Origin","Cache-Control":"no-store"}});
  try {return await route(request,env,origin,new URL(request.url));}
  catch {console.error("Admin-API Anfrage fehlgeschlagen");return json({error:"Dienst nicht verfügbar"},503,origin);}
}
