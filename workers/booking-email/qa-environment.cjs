'use strict';

const productionRef = 'ixczkhmvbjszgmlqznlk';
const qaVercelProject = 'prj_Em2AcB5QM9DLRHbcI8c8hVf0WVzS';
function previewOrigin(env) {
  const host=env.VERCEL_URL||'';
  if(env.VERCEL_ENV!=='preview'||env.VERCEL_PROJECT_ID!==qaVercelProject||!/^gooddiner(?:-qa)?-[a-z0-9][a-z0-9-]*-alexs-projects-6caacd12\.vercel\.app$/.test(host)) return null;
  return 'https://'+host;
}
function previewDatabase(env) {
  const ref=env.GD_BOOKING_MAIL_QA_PROJECT_REF||'';
  if(!/^[a-z0-9]{20}$/.test(ref)||ref===productionRef||env.GD_BOOKING_MAIL_QA_DB_URL!==`https://${ref}.supabase.co`) return null;
  return {ref,url:env.GD_BOOKING_MAIL_QA_DB_URL};
}
module.exports={previewOrigin,previewDatabase};
