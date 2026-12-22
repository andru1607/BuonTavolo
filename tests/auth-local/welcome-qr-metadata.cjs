'use strict';
// Accept synthetic campaign receipt via stdin, output metadata, no logging raw token.
const qa=require('../../client/candidates/welcome-qa-qr.js');
const prod=require('../../client/candidates/welcome-qr-attribution.js');
require('../../qr-core.js');
const input=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const link=qa.makeLink(input.restaurant_id,input.token);
if(prod.parse(link)!==null||!globalThis.GoodDinerQR.svg(link))throw Error('QA_ORIGIN_ISOLATION');
const metadata=qa.parse(link);
if(!metadata)throw Error('QA_METADATA_INVALID');
process.stdout.write(JSON.stringify(metadata));
