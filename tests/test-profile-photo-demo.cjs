'use strict';
const assert=require('node:assert/strict');
const {createEditor}=require('../client/candidates/profile-photo-demo.js');
async function run(){
let allowed=true,seq=0,pending=[],revoked=[];
const editor=createEditor({allowed:()=>allowed,prepare:()=>new Promise(resolve=>pending.push(resolve)),createURL:()=> 'blob:demo-'+(++seq),revokeURL:u=>revoked.push(u)});
const jpeg={type:'image/jpeg',size:1200};
assert.equal(editor.confirm(),false);
let a=editor.choose({});assert.equal(editor.snapshot().busy,true);pending.shift()(jpeg);assert.equal(await a,true);assert.equal(editor.snapshot().saved,null);
assert.equal(editor.confirm(),true);assert.equal(editor.snapshot().saved,'blob:demo-1');
a=editor.choose({});pending.shift()(jpeg);await a;editor.cancel();assert.equal(editor.snapshot().saved,'blob:demo-1');assert.deepEqual(revoked,['blob:demo-2']);
a=editor.choose({});let old=pending.shift();let b=editor.choose({});let fresh=pending.shift();old(jpeg);assert.equal(await a,false);fresh(jpeg);assert.equal(await b,true);assert.equal(editor.confirm(),true);assert.deepEqual(revoked,['blob:demo-2','blob:demo-1']);
a=editor.choose({});old=pending.shift();editor.detach();old(jpeg);assert.equal(await a,false);assert.equal(editor.snapshot().saved,'blob:demo-3');
a=editor.choose({});old=pending.shift();allowed=false;old(jpeg);assert.equal(await a,false);assert.equal(editor.confirm(),false);
allowed=true;a=editor.choose({});pending.shift()({type:'image/svg+xml',size:100});assert.equal(await a,false);assert.ok(editor.snapshot().error);
assert.equal(editor.remove(),true);assert.equal(editor.snapshot().saved,null);assert.deepEqual(revoked,['blob:demo-2','blob:demo-1','blob:demo-3']);
a=editor.choose({});old=pending.shift();editor.dispose();old(jpeg);assert.equal(await a,false);assert.equal(editor.snapshot().saved,null);assert.equal(await editor.choose({}),false);
console.log('Photo demo lifecycle: 24 assertions PASS');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
