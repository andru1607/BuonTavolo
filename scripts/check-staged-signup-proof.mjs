// Explicit staged endpoint check: no signup, no valid challenge, no DB writes.
import {readFileSync} from 'node:fs';
import {probeSignupProof} from './signup-proof-probe.mjs';
const config=readFileSync(new URL('../config.js',import.meta.url),'utf8');
const key=config.match(/supabasePublishableKey:\s*["'](sb_publishable_[A-Za-z0-9_-]+)["']/)?.[1];
try{
 const result=await probeSignupProof({publishableKey:key,checkProvider:true});
 console.log('PASS staged endpoint negative checks: '+result.checks.join(', '));
 console.log('LIMIT: no positive Cloudflare challenge or database enforcement verified');
}catch(err){console.error('FAIL staged endpoint: '+err.message);process.exitCode=1;}
