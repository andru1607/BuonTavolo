'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const cp=require('node:child_process');
const root=path.join(__dirname,'..');
const ignore=fs.readFileSync(path.join(root,'.vercelignore'),'utf8');
assert.equal(ignore.split(/\r?\n/).find(s=>s.trim()&&!s.startsWith('#')),'/*','deployment is default-deny');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'gd-deploy-allowlist-'));
try{
  cp.execFileSync('git',['init','-q',temp]);
  fs.writeFileSync(path.join(temp,'.gitignore'),ignore);
  function allowed(p){
    const r=cp.spawnSync('git',['-C',temp,'check-ignore','--no-index','-q','--',p]);
    assert.ok([0,1].includes(r.status),'git ignore evaluation failed');
    return r.status===1;
  }
  const required=['index.html','scopri.html','guida-ristoranti.html','business.html','config.js','official.js','official.css','sw.js','install.js','install.css','manifest.webmanifest','robots.txt','sitemap.xml','design-v2.css','signature.css','signature-refined.css','cinema.js','cinema.css','qr-core.js','turnstile.js','preview-catalog.json','api/moderation-guide.js','vercel.json','package.json','icons/cinema-table.jpg','icons/icon-192.png','icons/editions/italia-icons-golden-brew-minimal.jpg','studio/index.html','studio/studio.js','studio/style.css','studio/manifest.webmanifest','studio/icon.svg','studio/vercel.json'];
  const forbidden=['database/README.md','database/schema.sql','tests/test-http-headers.cjs','docs/launch-privacy-security-review.md','docs/internal.txt','scripts/live-smoke.mjs','supabase/functions/business-pilot-lead/index.ts','.github/workflows/gooddiner-tests.yml','README.md','test-rating.cjs','backup.tar.gz','.env','credentials.json','unexpected.js','studio/notes.txt','icons/internal.txt','api/extra.js'];
  for(const p of required){assert.ok(fs.existsSync(path.join(root,p)),p+' missing from candidate');assert.ok(allowed(p),p+' blocked by deployment allowlist');}
  for(const p of forbidden)assert.ok(!allowed(p),p+' accidentally included in deployment inputs');
  // Check that all exact allowlist entries exist; unknown new files remain excluded.
  const explicit=ignore.split(/\r?\n/).filter(s=>s.startsWith('!/')&&!s.endsWith('/')).map(s=>s.slice(2));
  for(const p of explicit){assert.ok(fs.existsSync(path.join(root,p)),p+' missing');assert.ok(allowed(p),p+' excluded');}
  console.log('PASS deployment allowlist: '+required.length+' essentials, '+forbidden.length+' denied, '+explicit.length+' explicit files');
}finally{fs.rmSync(temp,{recursive:true,force:true});}
