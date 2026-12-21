/* Candidate only: invoke a reviewed, read-only, sandboxed single-shot JPEG binary. */
'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
function makeJpegCodec({binary,spawnImpl=spawn,timeoutMs=2500}){
 if(!path.isAbsolute(binary)||!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>5000)throw Error('Invalid codec configuration');
 return async input=>{
  if(!(input instanceof Uint8Array)||input.length>200000||input.length<5)throw Error('Invalid input');
  return new Promise((resolve,reject)=>{
   let child;try{child=spawnImpl(binary,[],{shell:false,stdio:['pipe','pipe','ignore'],env:{GOMEMLIMIT:'32MiB',GOMAXPROCS:'1'},windowsHide:true});}catch{reject(Error('Codec unavailable'));return;}
   let settled=false,total=0,parts=[];
   const fail=()=>{if(settled)return;settled=true;clearTimeout(timer);child.kill('SIGKILL');reject(Error('JPEG rejected'));};
   const timer=setTimeout(fail,timeoutMs);
   child.on('error',fail);child.stdin.on('error',fail);child.stdout.on('error',fail);
   child.stdout.on('data',b=>{if(settled)return;total+=b.length;if(total>200000){fail();return;}parts.push(b);});
   child.on('close',code=>{if(settled)return;if(code!==0||total<5){fail();return;}settled=true;clearTimeout(timer);resolve(Buffer.concat(parts));});
   child.stdin.end(Buffer.from(input));
  });
 };
}
module.exports={makeJpegCodec};
