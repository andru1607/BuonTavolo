/* Candidate only, not imported by the real signup flow. Public QR token is not proof of attendance. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.GoodDinerWelcomeQR=factory();})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const origins=new Set(['https://www.gooddiner.it','https://gooddiner.it']);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i,token=/^[a-f0-9]{64}$/;
function parse(href){
 if(typeof href!=='string'||href.length>2048)return null;
 try{const u=new URL(href);if(!origins.has(u.origin)||u.pathname!=='/'||u.username||u.password||u.hash)return null;
 const r=u.searchParams.getAll('gd_invite'),s=u.searchParams.getAll('gd_source'),t=u.searchParams.getAll('gd_campaign');
 if(r.length!==1||s.length!==1||t.length!==1||s[0]!=='flyer'||!uuid.test(r[0])||!token.test(t[0]))return null;
 return {restaurant_id:r[0].toLowerCase(),token:t[0]};
 }catch{return null;}
}
function metadata(href){const p=parse(href);return p?{gd_marketing_restaurant:p.restaurant_id,gd_marketing_channel:'flyer',gd_welcome_campaign:p.token}:{};}
function makeLink(id,code){if(typeof id!=='string'||typeof code!=='string'||!uuid.test(id)||!token.test(code))throw Error('Invalid campaign receipt');const u=new URL('https://www.gooddiner.it/');u.searchParams.set('gd_invite',id.toLowerCase());u.searchParams.set('gd_source','flyer');u.searchParams.set('gd_campaign',code);return u.href;}
// Only physical restaurant materials carry the welcome campaign. Social QR/link stays ordinary.
function materialLink(format,id,href){if(!['flyer','sticker'].includes(format)||typeof id!=='string')throw Error('Invalid bonus material');const p=parse(href);if(!p||p.restaurant_id!==id.toLowerCase())throw Error('Invalid campaign link');return makeLink(p.restaurant_id,p.token);}
return {parse,metadata,makeLink,materialLink};
});
