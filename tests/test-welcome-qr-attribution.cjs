'use strict';
const assert=require('node:assert/strict');const {parse,metadata,makeLink}=require('../client/candidates/welcome-qr-attribution.js');
const id='30000000-0000-4000-8000-000000000001',token='a'.repeat(64),link=makeLink(id,token);
assert.deepEqual(parse(link),{restaurant_id:id,token});
assert.deepEqual(metadata(link),{gd_marketing_restaurant:id,gd_marketing_channel:'flyer',gd_welcome_campaign:token});
for(const href of [link+'&gd_campaign='+token,link+'&gd_invite='+id,link.replace('flyer','social'),link.replace('https:','http:'),link.replace('www.gooddiner.it','gooddiner.example.invalid'),link.replace('gd_campaign=','fake='),link+'#fragment',link.replace(token,'bad'),link.replace('/?','/booking?')]){assert.equal(parse(href),null);assert.deepEqual(metadata(href),{});}
assert.throws(()=>makeLink(id,'bad'));console.log('WELCOME_QR_PARSE_PASS 9 invalid inputs rejected; no actual signup or authorization');
