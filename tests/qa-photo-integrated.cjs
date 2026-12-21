/* Synthetic CI only. No hosted database, Auth credentials or HTTP listener. */
'use strict';
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {makeJpegCodec}=require('../server/candidates/profile-photo-codec.cjs');
const {makePhotoGateway,makeSqlAdapter}=require('../server/candidates/profile-photo-gateway.cjs');
const id=n=>'00000000-0000-0000-0000-00000000000'+n;
const session=n=>'10000000-0000-0000-0000-00000000000'+n;
const visit='30000000-0000-0000-0000-000000000001';
const origin='https://qa.example.invalid';
const dbContainer=process.env.QA_PG_CONTAINER;
if(!/^[a-f0-9]{12,64}$/.test(dbContainer||''))throw Error('Missing isolated PostgreSQL container');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const functions={photo_rate_take:3,photo_put:3,photo_grant_visit:4,photo_read_self:2,photo_read_visit:3,photo_remove:2,photo_revoke_visit:3};
function fixtureQuery(sql){
 const result=spawnSync('docker',['exec','-i',dbContainer,'psql','-X','-Atq','-U','postgres','-d','gooddiner_photo_qa','-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8',timeout:8000,maxBuffer:500000});
 if(result.error||result.status!==0)throw Error(result.stderr?.includes('PHOTO_DENIED')?'PHOTO_DENIED':result.stderr?.includes('PHOTO_INVALID')?'PHOTO_INVALID':'fixture query failed');
 return result.stdout.trim();
}
function fixtureLiteral(v){
 if(typeof v==='boolean')return String(v);
 if(Buffer.isBuffer(v)&&v.length<=200000)return "decode('"+v.toString('hex')+"','hex')";
 if(typeof v==='string'&&uuid.test(v))return "'"+v+"'::uuid";
 throw Error('Unsupported fixture argument');
}
const pool={async query({text,values}){
 const m=/^select gd_private\.(photo_[a-z_]+)\(([^)]*)\) as value$/.exec(text);
 if(!m||!Object.hasOwn(functions,m[1])||values.length!==functions[m[1]]||m[2]!==values.map((_,i)=>'$'+(i+1)).join(','))throw Error('Unknown fixture query');
 const expr='gd_private.'+m[1]+'('+values.map(fixtureLiteral).join(',')+')';
 const read=m[1].startsWith('photo_read_');
 const raw=fixtureQuery('set role gd_photo_gateway; select '+(read?"coalesce(encode("+expr+",'hex'),'NULL')":expr)+';');
 return {rows:[{value:read?(raw==='NULL'?null:Buffer.from(raw,'hex')):raw==='t'?true:raw==='f'?false:raw}]};
}};
const codec=makeJpegCodec({binary:process.argv[2],timeoutMs:5000});
const handler=makePhotoGateway({appOrigin:origin,verify:async token=>{const n=Number(token.slice(-1));return /^fixture-[1-5]$/.test(token)?{id:id(n),session:session(n)}:null;},db:makeSqlAdapter(pool),reencode:async input=>{try{return await codec(input);}catch{throw Object.assign(Error('Invalid photo'),{status:422});}}});
const src=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzfTtA6fJXXadoHT5P0rpNO0Dp8n6V12naB0+SilVDIc+21P/Z','base64');
const secret=Buffer.from('GD_QA_SYNTHETIC_GPS');
const metadata=Buffer.concat([Buffer.from([255,254,0,secret.length+2]),secret]);
const tagged=Buffer.concat([src.subarray(0,2),metadata,src.subarray(2)]);
let passed=0;
async function request(n,op,expected,arg){
 let body,ct;
 if(op==='put'){body=arg;ct='image/jpeg';}
 else if(arg!==undefined){body=JSON.stringify(arg);ct='application/json';}
 const headers={origin,authorization:'Bearer fixture-'+n};if(ct)headers['content-type']=ct;
 const res=await handler(new Request(origin+'/api/profile-photo/'+op,{method:'POST',headers,body}),op);
 assert.equal(res.status,expected,op+' / actor '+n);assert.match(res.headers.get('cache-control'),/no-store/);passed++;
 return res;
}
(async()=>{
 await request(1,'put',422,Buffer.from([255,216,255,1,255,217]));
 const a=await (await request(1,'put',200,tagged)).json();
 const image=Buffer.from(await (await request(1,'self',200)).arrayBuffer());
 assert.equal(image.includes(secret),false);assert.equal(image.equals(tagged),false);
 await request(2,'self',404);await request(3,'visit',404,{visit_id:visit});
 await request(1,'grant',204,{visit_id:visit,revision:a.revision});
 const shared=Buffer.from(await (await request(3,'visit',200,{visit_id:visit})).arrayBuffer());
 assert.deepEqual(shared,image);
 await request(4,'visit',404,{visit_id:visit});
 const b=await (await request(1,'put',200,src)).json();assert.notEqual(a.revision,b.revision);
 await request(1,'grant',403,{visit_id:visit,revision:a.revision});
 await request(3,'visit',404,{visit_id:visit});
 await request(1,'grant',204,{visit_id:visit,revision:b.revision});
 await request(1,'revoke',204,{visit_id:visit});await request(3,'visit',404,{visit_id:visit});
 await request(1,'grant',204,{visit_id:visit,revision:b.revision});
 await request(1,'remove',204);await request(1,'self',404);await request(3,'visit',404,{visit_id:visit});
 assert.equal(fixtureQuery('select count(*) from gd_private.customer_photo_private;'),'0');
 assert.equal(fixtureQuery('select count(*) from gd_private.customer_photo_visit_grant;'),'0');
 console.log('PHOTO_INTEGRATION_PASS '+passed+' HTTP contract checks; actual sandbox codec + PostgreSQL; synthetic Auth only; metadata absent; image and consent rows removed');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
