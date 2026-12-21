'use strict';
const assert=require('node:assert/strict');
const {makeJpegCodec}=require('./profile-photo-codec.cjs');
(async()=>{
 const codec=makeJpegCodec({binary:process.argv[2]});
 await assert.rejects(codec(Uint8Array.of(255,216,255,0,255,217)));
 console.log('Codec child-process invalid JPEG rejection PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
