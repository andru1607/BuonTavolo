'use strict';
// Do not print matched content. Only public shipping source, not secrets or historical private data.
const fs=require('node:fs'),cp=require('node:child_process'),assert=require('node:assert/strict');
const list=cp.execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(x=>/^(?:[^/]+\.(?:js|html|json)|api\/.*\.(?:js|ts)|studio\/.*\.(?:js|html|json)|supabase\/functions\/.*\.(?:mjs|ts|js))$/.test(x));
const found=[];
for(const f of list){
 const s=fs.readFileSync(f,'utf8');
 if(/sb_secret_[A-Za-z0-9_-]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|sk_live_[A-Za-z0-9]{16,}/.test(s))found.push(f);
 for(const m of s.matchAll(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)){
  try{const c=JSON.parse(Buffer.from(m[0].split('.')[1],'base64url').toString('utf8'));if(c.role==='service_role')found.push(f);}catch{}
 }
}
assert.equal(found.length,0,'potential secret-shaped literals in shipping files: '+[...new Set(found)].join(', '));
console.log('PASS shipping source secret-pattern scan: '+list.length+' files; not full repository history or runtime env scan');
