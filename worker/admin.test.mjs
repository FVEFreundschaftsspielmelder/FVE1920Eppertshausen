import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleAdmin } from './admin.js';
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE reports(id TEXT PRIMARY KEY,team TEXT,opponent TEXT,match_date TEXT,match_time TEXT,venue TEXT,match_type TEXT,players INTEGER,class_leader TEXT,remarks TEXT,internal_notes TEXT DEFAULT '',status TEXT DEFAULT 'open',created_at TEXT,updated_at TEXT,forwarded_at TEXT,confirmed_at TEXT,archived_at TEXT,deleted_at TEXT); CREATE TABLE report_status_history(id INTEGER PRIMARY KEY,report_id TEXT,old_status TEXT,new_status TEXT,changed_at TEXT); CREATE TABLE admin_sessions(token_hash TEXT PRIMARY KEY, expires_at INTEGER);`);
const id=crypto.randomUUID();
db.prepare('INSERT INTO reports(id,team,opponent,match_date,match_time,venue,match_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id,'D1','Testverein','2026-12-10','10:00','Testplatz','Heimspiel','2026-12-02T00:00:00Z','2026-12-02T00:00:00Z');
function prepare(sql){let args=[];const stmt=db.prepare(sql);return {bind(...values){args=values;return this;},first(){return stmt.get(...args)||null;},all(){return {results:stmt.all(...args)};},run(){return {meta:{changes:Number(stmt.run(...args).changes)}};}};}
const env={SITE_ORIGIN:'https://example.test',ADMIN_PASSWORD:'synthetic-test-password',MAIL_RATE_LIMITER:{limit:async()=>({success:true})},DB:{prepare,async batch(stmts){db.exec('BEGIN');try{const results=stmts.map(s=>s.run());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}}};
async function call(path,method='GET',data,token){const headers={Origin:env.SITE_ORIGIN,'CF-Connecting-IP':'192.0.2.1',...(data?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})};return handleAdmin(new Request('https://worker.example.test'+path,{method,headers,...(data?{body:JSON.stringify(data)}:{})}),env);}
assert.equal((await call('/admin/reports')).status,401);
assert.equal((await call('/admin/login','POST',{password:'incorrect-test-password'})).status,401);
const login=await call('/admin/login','POST',{password:env.ADMIN_PASSWORD});assert.equal(login.status,200);const {token}=await login.json();assert.match(token,/^[a-f0-9]{64}$/);
const records=await(await call('/admin/reports','GET',null,token)).json();assert.equal(records.total,1);
const edit=await call('/admin/reports/'+id,'PATCH',{status:'confirmed',notes:'Testnotiz',updated_at:records.reports[0].updated_at},token);assert.equal(edit.status,200);
const history=await(await call('/admin/reports/'+id+'/history','GET',null,token)).json();assert.equal(history.history[0].new_status,'confirmed');
const updated=await(await call('/admin/reports','GET',null,token)).json();assert.equal(updated.reports[0].internal_notes,'Testnotiz');assert.ok(updated.reports[0].confirmed_at);
assert.equal((await call('/admin/reports/'+id,'PATCH',{action:'trash',updated_at:updated.reports[0].updated_at},token)).status,200);
assert.equal((await(await call('/admin/reports','GET',null,token)).json()).total,0);
const trash=await(await call('/admin/reports?view=trash','GET',null,token)).json();assert.equal(trash.total,1);
assert.equal((await call('/admin/reports/'+id,'PATCH',{action:'restore',updated_at:trash.reports[0].updated_at},token)).status,200);
const csv=await call('/admin/export','GET',null,token);assert.equal(csv.status,200);assert.match(await csv.text(),/Testverein/);
assert.equal((await call('/admin/logout','POST',null,token)).status,200);
assert.equal((await call('/admin/reports','GET',null,token)).status,401);
console.log('PASS: protected login, listing, status history, notes, trash, restore, export and logout');
