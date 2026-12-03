'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
async function run(fail){const handlers={};let activation=0,work;
vm.runInNewContext(source,{caches:{open:async()=>({addAll:async()=>{if(fail)throw Error('network');}})},self:{addEventListener:(n,f)=>handlers[n]=f,skipWaiting:async()=>{activation++;}}});
handlers.install({waitUntil:p=>{work=p}});let rejected=false;try{await work}catch{rejected=true}return {activation,rejected};}
(async()=>{assert.deepEqual(await run(true),{activation:0,rejected:true});assert.deepEqual(await run(false),{activation:1,rejected:false});console.log('PASS: precache installation failure blocks activation');})().catch(e=>{console.error(e);process.exitCode=1});
