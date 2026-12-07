'use strict';

const {previewOrigin,previewDatabase}=require('../workers/booking-email/qa-environment.cjs');
module.exports=function(req,res){
  const origin=previewOrigin(process.env),db=previewDatabase(process.env);
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Type','application/javascript; charset=utf-8');
  if(req.method!=='GET')return res.status(405).send('');
  const key=process.env.GD_BOOKING_MAIL_QA_PUBLISHABLE_KEY||'';
  if(!origin||req.headers.host!==new URL(origin).host||!db||!/^sb_publishable_[a-z0-9_-]+$/i.test(key))
    return res.status(503).send('window.GOODDINER_PUBLIC_CONFIG = {};');
  return res.status(200).send('window.GOODDINER_PUBLIC_CONFIG = '+JSON.stringify({
    bookingMailQARef:db.ref,supabaseUrl:db.url,supabasePublishableKey:key,registrationEnabled:false
  })+';');
};
