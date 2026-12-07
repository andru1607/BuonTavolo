'use strict';

// On this dedicated branch, the ordinary web entry point must not connect to live Supabase.
const fs=require('node:fs');
const qaBranch=process.env.VERCEL_GIT_COMMIT_REF==='feat/booking-email-communications';
if(qaBranch&&process.env.VERCEL_ENV==='production')throw Error('The booking-mail QA branch cannot build for production');
if(process.env.VERCEL_ENV!=='production')
  fs.writeFileSync('config.js','window.GOODDINER_PUBLIC_CONFIG = {};\n');
