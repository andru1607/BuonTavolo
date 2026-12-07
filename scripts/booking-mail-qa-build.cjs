'use strict';

const fs=require('node:fs');
const out='public';
if(process.env.VERCEL_ENV!=='preview'){
  throw Error('This booking-mail QA candidate only builds for Vercel Preview');
}
if(fs.existsSync(out)){
  throw Error('Unexpected public directory: the QA build will not publish pre-existing files');
}
fs.mkdirSync(out);
for(const file of ['booking-mail-qa.html','official.js','official.css','design-v2.css','turnstile.js','client-export.js','qr-core.js','auth-feedback.js']){
  fs.copyFileSync(file,out+'/'+file);
}
fs.cpSync('icons',out+'/icons',{recursive:true});
fs.writeFileSync(out+'/config.js','window.GOODDINER_PUBLIC_CONFIG = {};\n');
fs.writeFileSync(out+'/index.html','<!doctype html><html lang="it"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GoodDiner QA</title><a href="/booking-mail-qa.html">Apri GoodDiner QA</a></html>');
