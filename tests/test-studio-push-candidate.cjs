'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const sql=read('database/candidates/gooddiner_studio_push.sql'),worker=read('supabase/functions/gooddiner-studio-push/index.ts'),sw=read('studio/studio-push-sw.js'),app=read('studio/studio.js');
assert.match(sql,/enabled boolean not null default false/);
assert.match(sql,/references auth.sessions\(id\) on delete cascade/);
assert.match(sql,/not gd_studio_private.studio_push_session_valid\(uid,sid\)/);
assert.match(sql,/for update skip locked/);
assert.match(sql,/jsonb_array_elements_text\(d.leased_keys\)/);
assert.match(sql,/revoke all on function public.gooddiner_studio_push_claim\(text\),public.gooddiner_studio_push_ack\(text,uuid,uuid,text\) from public,anon,authenticated,service_role/);
assert.match(sql,/grant execute on function public.gooddiner_studio_push_claim\(text\),public.gooddiner_studio_push_ack\(text,uuid,uuid,text\) to service_role/);
assert.match(worker,/GOODDINER_STUDIO_PUSH_PROJECT_REF/);
assert.match(worker,/JSON.stringify\(\{type:j.test\?"studio-test":"studio-activity"\}\)/);
assert.doesNotMatch(sw,/caches\.|addEventListener\('fetch'/);
assert.match(sw,/showNotification\('GoodDiner Studio'/);
assert.match(sw,/gd_studio_notices=1/);
assert.match(app,/Notification.requestPermission\(\)/);
assert.match(app,/studioPushInfo\?\.ready/);
assert.match(app,/studioPushAfterLogout\(sessionEpoch\)/);
assert.match(read('studio/vercel.json'),/worker-src 'self'/);
console.log('PASS isolated Studio push candidate: fail closed, session binding, worker-only claims, generic notification content');

// Execute the actual endpoint predicate after stripping its TypeScript annotation.
const allowedLine=worker.split('\n').find(x=>x.startsWith('const allowed='));
const allow=require('node:vm').runInNewContext(allowedLine.replace('(s:string)','(s)')+';allowed',{URL});
for(const endpoint of ['https://web.push.apple.com/path','https://abc-123.push.apple.com/path','https://fcm.googleapis.com/fcm/send/fixture','https://updates.push.services.mozilla.com/wpush/v2/fixture'])assert.equal(allow(endpoint),true,endpoint);
for(const endpoint of ['https://web.push.apple.com.evil.example/path','http://web.push.apple.com/path','https://web.push.apple.com:444/path','https://user@web.push.apple.com/path','https://web.push.apple.com/path#bad','https://localhost/path'])assert.equal(allow(endpoint),false,endpoint);
console.log('PASS actual push endpoint allowlist, including Apple and Google');
