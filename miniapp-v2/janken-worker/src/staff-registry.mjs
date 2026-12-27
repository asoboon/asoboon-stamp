import {DurableObject} from 'cloudflare:workers';
const json=(o,status=200)=>Response.json(o,{status,headers:{'Cache-Control':'no-store'}});
const day=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
const INVITE_MS=15*60000,DEVICE_MS=30*86400000,MAX_ACTIVE=20;
const validToken=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{22}$/.test(x);
export class StaffRegistry extends DurableObject{
 constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.sql=ctx.storage.sql;ctx.blockConcurrencyWhile(async()=>{for(const s of [
 'CREATE TABLE IF NOT EXISTS staff_devices(id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, revoked INTEGER)',
 'CREATE TABLE IF NOT EXISTS staff_invites(hash TEXT PRIMARY KEY, label TEXT NOT NULL, expires INTEGER NOT NULL, used INTEGER)',
 'CREATE TABLE IF NOT EXISTS staff_budget(day TEXT NOT NULL, bucket TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day,bucket))'
 ])this.sql.exec(s)})}
 all(q,...p){return this.sql.exec(q,...p).toArray()} get(q,...p){return this.all(q,...p)[0]}
 budget(bucket,cap){let d=day(),n=this.get('SELECT n FROM staff_budget WHERE day=? AND bucket=?',d,bucket)?.n||0;if(n>=cap)return false;this.sql.exec('INSERT INTO staff_budget VALUES(?,?,1) ON CONFLICT(day,bucket) DO UPDATE SET n=n+1',d,bucket);return true}
 async fetch(r){try{const path=new URL(r.url).pathname,now=Date.now(),x=r.method==='POST'?await r.json():{};
 if(path==='/admin-rate'&&r.method==='POST')return this.ctx.storage.transactionSync(()=>this.budget('admin-login',20)?json({ok:true}):json({error:'admin_rate'},429));
 if(path==='/list'&&r.method==='GET')return json({devices:this.all('SELECT id,label,created,expires,revoked FROM staff_devices ORDER BY created DESC LIMIT 100'),pending:Number(this.get('SELECT count(*) n FROM staff_invites WHERE used IS NULL AND expires>?',now).n),maxActive:MAX_ACTIVE});
 if(path==='/issue'&&r.method==='POST'){if(!validToken(x.hash)||typeof x.label!=='string'||x.label.length<1||x.label.length>40||/[\u0000-\u001f\u007f]/.test(x.label))return json({error:'invalid'},400);return this.ctx.storage.transactionSync(()=>{if(!this.budget('invite',20))return json({error:'invite_rate'},429);const active=Number(this.get('SELECT count(*) n FROM staff_devices WHERE revoked IS NULL AND expires>?',now).n),pending=Number(this.get('SELECT count(*) n FROM staff_invites WHERE used IS NULL AND expires>?',now).n);if(active+pending>=MAX_ACTIVE)return json({error:'device_limit'},409);this.sql.exec('INSERT INTO staff_invites VALUES(?,?,?,NULL)',x.hash,x.label,now+INVITE_MS);return json({ok:true,expiresAt:now+INVITE_MS})})}
 if(path==='/enroll'&&r.method==='POST'){if(!validToken(x.inviteHash)||!validToken(x.deviceHash)||!validId(x.id))return json({error:'invalid'},400);return this.ctx.storage.transactionSync(()=>{if(!this.budget('enroll',60))return json({error:'enroll_rate'},429);const i=this.get('SELECT label,expires,used FROM staff_invites WHERE hash=?',x.inviteHash);if(!i||i.used!==null||i.expires<=now)return json({error:'invite_invalid'},401);if(Number(this.get('SELECT count(*) n FROM staff_devices WHERE revoked IS NULL AND expires>?',now).n)>=MAX_ACTIVE)return json({error:'device_limit'},409);this.sql.exec('INSERT INTO staff_devices VALUES(?,?,?,?,?,NULL)',x.id,x.deviceHash,i.label,now,now+DEVICE_MS);this.sql.exec('UPDATE staff_invites SET used=? WHERE hash=? AND used IS NULL',now,x.inviteHash);return json({ok:true,id:x.id,expiresAt:now+DEVICE_MS})})}
 if(path==='/check'&&r.method==='POST'){if(!validToken(x.hash))return json({error:'device_required'},401);const d=this.get('SELECT id,expires,revoked FROM staff_devices WHERE hash=?',x.hash);return d&&d.revoked===null&&d.expires>now?json({id:d.id,expiresAt:d.expires}):json({error:'device_invalid'},401)}
 if(path==='/check-id'&&r.method==='POST'){if(!validId(x.id))return json({error:'device_required'},401);const d=this.get('SELECT id,expires,revoked FROM staff_devices WHERE id=?',x.id);return d&&d.revoked===null&&d.expires>now?json({id:d.id,expiresAt:d.expires}):json({error:'device_invalid'},401)}
 if(path==='/revoke'&&r.method==='POST'){if(!validId(x.id))return json({error:'invalid'},400);return this.ctx.storage.transactionSync(()=>{if(!this.get('SELECT id FROM staff_devices WHERE id=?',x.id))return json({error:'not_found'},404);this.sql.exec('UPDATE staff_devices SET revoked=COALESCE(revoked,?) WHERE id=?',now,x.id);return json({ok:true,id:x.id})})}
 return json({error:'not_found'},404)
 }catch{return json({error:'registry_failed'},503)}}
}
