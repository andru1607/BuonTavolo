/* Disposable QA QR codec. Not imported by production, not a hosted QA activation.
 * Exact local web origin and explicit marker; production codec never accepts it.
 */
'use strict';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i,TOKEN=/^[a-f0-9]{64}$/;
const ORIGIN='http://127.0.0.1:8768';
function makeLink(restaurant,token){
 if(!UUID.test(restaurant||'')||!TOKEN.test(token||''))throw Error('QA_CAMPAIGN_INVALID');
 const u=new URL('/',ORIGIN);
 u.searchParams.set('gd_qa','1');u.searchParams.set('gd_invite',restaurant.toLowerCase());u.searchParams.set('gd_source','flyer');u.searchParams.set('gd_campaign',token);return u.href;
}
function parse(href){
 if(typeof href!=='string'||href.length>2048)return null;
 try{const u=new URL(href);if(u.origin!==ORIGIN||u.pathname!=='/'||u.username||u.password||u.hash)return null;
 const fields=['gd_qa','gd_invite','gd_source','gd_campaign'];if([...u.searchParams.keys()].length!==4||fields.some(k=>u.searchParams.getAll(k).length!==1))return null;
 const [qa,restaurant,source,token]=fields.map(k=>u.searchParams.get(k));
 if(qa!=='1'||source!=='flyer'||!UUID.test(restaurant)||!TOKEN.test(token))return null;
 return {gd_marketing_restaurant:restaurant.toLowerCase(),gd_marketing_channel:'flyer',gd_welcome_campaign:token};
 }catch{return null;}
}
module.exports={makeLink,parse};
