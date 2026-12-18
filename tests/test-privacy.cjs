'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const read=x=>fs.readFileSync(path.join(__dirname,'..',x),'utf8');

const sql=read('database/gooddiner_privacy_requests.sql');
assert.ok(sql.includes('alter table public.privacy_requests enable row level security'));
assert.ok(sql.includes('revoke all on public.privacy_requests from public,anon,authenticated'));
assert.ok(sql.includes('using (requester_id=(select auth.uid()))'));
assert.ok(sql.includes('grant insert (requester_id,request_kind,details)'), 'no client grant for status changes');
assert.ok(sql.includes("current_user <> 'postgres'"),'private resolutions are administrator-only');
assert.ok(sql.includes('revoke all on function gd_private.close_privacy_request'));

async function exercise(){
 const exportCode=read('client-export.js');
 const exportedWindow={};
 vm.runInNewContext(exportCode,{window:exportedWindow});
 const clientData=exportedWindow.GoodDinerDataExport;
 const user={id:'customer-1',email:'client@example.test',is_anonymous:false};
 const requested=[],pages=[],privateCalls=[];let listener=null,unsubscribed=0;
 const sb={
  auth:{getUser:async()=>({data:{user},error:null}),onAuthStateChange(fn){listener=fn;return{data:{subscription:{unsubscribe(){unsubscribed++;listener=null;}}}}}},
  async rpc(name,p){assert.equal(name,'gooddiner_export_private');assert.equal(p.p_offset,0);privateCalls.push(p.p_category);return {data:p.p_category==='bookings'?[{id:'own-booking'}]:[],error:null};},
  from(table){
    let ownField=null,ownId=null;
    const ordering=[];
    return {
      select(){return this;},eq(field,value){ownField=field;ownId=value;return this;},order(field){ordering.push(field);return this;},
      async single(){return {data:{id:user.id,nickname:'Cliente',customer_code:'GD-OWN'},error:null};},
      async range(start,end){
        requested.push({table,ownField,ownId,start,end});
        if(ownId!==user.id)throw Error('Export not restricted to authenticated user');
        if(table!=='visits')return {data:[],error:null};
        // Equal timestamps can be returned in different orders for separate requests.
        const tied=Array.from({length:501},(_,i)=>({id:'visit-'+i,customer_id:user.id,checked_in_at:'2026-11-30T12:00:00Z'}));
        if(ordering.includes('id')) tied.sort((a,b)=>a.id.localeCompare(b.id));
        else if(start>0) tied.reverse();
        const result=tied.slice(start,end+1);
        pages.push(result.length);
        return {data:result,error:null};
      }
    };
  }
 };
 const data=await clientData.collect(sb,user);
 assert.equal(data.visits.length,501,'all personal rows beyond 250 are exported');
 assert.equal(new Set(data.visits.map(row=>row.id)).size,501,'each visit with an identical timestamp exported once');
 assert.deepEqual(pages,[500,1]);
 assert.equal(data.account.email,'client@example.test');
 assert.equal(privateCalls.length,13);assert.equal(data.bookings[0].id,'own-booking');assert.ok(privateCalls.includes('push_preferences'));
 assert.equal(requested.length,6,'two visits pages plus four additional personal tables');
 assert.ok(requested.every(item=>item.ownId===user.id));
 assert.equal(requested.find(item=>item.table==='privacy_requests').ownField,'requester_id');
 assert.ok(!JSON.stringify(data).includes('access_token'));
 assert.equal(unsubscribed,1);
 await assert.rejects(clientData.collect({auth:{getUser:async()=>({data:{user:{id:'another'}}}),onAuthStateChange:sb.auth.onAuthStateChange}},user),/Sessione non valida/);
 const originalRpc=sb.rpc;
 sb.rpc=async()=>{listener('SIGNED_IN',{user:{id:'another'}});listener('SIGNED_IN',{user});return{data:[{id:'foreign-fixture'}],error:null};};
 await assert.rejects(clientData.collect(sb,user),/Sessione cambiata/);
 assert.equal(unsubscribed,3);sb.rpc=originalRpc;

 // A temporary failure on a later private page must allow a complete retry.
 const offsets=[];
 let failSecondPage=true;
 sb.rpc=async(name, params)=>{
   if(params.p_category!=='bookings')return originalRpc(name,params);
   offsets.push(params.p_offset);
   if(params.p_offset===500 && failSecondPage)return {data:null,error:{message:'Offline'}};
   const count=params.p_offset===0?500:1;
   return {data:Array.from({length:count},(_,i)=>({id:'demo-'+(params.p_offset+i)})),error:null};
 };
 await assert.rejects(clientData.collect(sb,user),/Riprova/);
 assert.equal(listener,null);
 failSecondPage=false;
 const retried=await clientData.collect(sb,user);
 assert.deepEqual(offsets,[0,500,0,500]);
 assert.deepEqual(Array.from(retried.bookings,row=>row.id),Array.from({length:501},(_,i)=>'demo-'+i));
 assert.equal(listener,null);
 sb.rpc=originalRpc;

 const events={},app={innerHTML:'',classList:{toggle(){}}},toast={};
 const privacyRows=[];
 let insertCount=0;
 const context={
   sdk:{createClient:()=>({
     auth:{onAuthStateChange(){},getUser:async()=>({data:{user},error:null})},
     from(table){
       return {
        select(){return this;},eq(){return this;},order(){return this;},limit(){return this;},
        get data(){return table==='privacy_requests'?privacyRows:[];},get error(){return null;},
        single(){return {data:{id:user.id,nickname:'Cliente',customer_code:'GD-OWN'},error:null};},
        insert(payload){insertCount++;if(table==='privacy_requests')privacyRows.push({id:'req-1',...payload,status:'received',created_at:'2026-11-21T15:00:00Z'});return Promise.resolve({error:null});}
       };
     }
   })},
   window:{GOODDINER_PUBLIC_CONFIG:{supabaseUrl:'https://ixczkhmvbjszgmlqznlk.supabase.co',supabasePublishableKey:'sb_publishable_test'},scrollTo(){}},
   document:{getElementById:id=>id==='app'?app:id==='toast'?toast:null,addEventListener:(event,fn)=>events[event]=fn},
   sessionStorage:{getItem(){return null;}},setTimeout(){},clearTimeout(){}
 };
 vm.runInNewContext(read('official.js').replace(/import\('https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^']+'\)/,'Promise.resolve(globalThis.sdk)'),context);
 const gd=context.window.GD;
 await new Promise(resolve=>setImmediate(resolve)); // finish async Supabase init before rendering signed-in profile
 gd.state.user=user;gd.state.profile={id:user.id,nickname:'Cliente',customer_code:'GD-OWN'};
 gd.state.section='profile';gd.state.view='app';gd.render();
 await events.click({preventDefault(){},target:{closest:()=>({dataset:{action:'profile-panel',id:'privacy'}})}});
 assert.match(app.innerHTML,/id="privacy-request-form"/);
 assert.match(app.innerHTML,/data-action="export-data"/);
 const send=(kind,details)=>events.submit({preventDefault(){},target:{id:'privacy-request-form',elements:{kind:{value:kind},details:{value:details}}}});
 await send('erasure','Desidero la valutazione della cancellazione del mio account.');
 assert.equal(insertCount,1);
 assert.equal(privacyRows[0].requester_id,user.id);
 assert.equal(privacyRows[0].request_kind,'erasure');
 assert.match(app.innerHTML,/Ricevuta/);
 await send('erasure','Un secondo invio non deve duplicare la richiesta.');
 assert.equal(insertCount,1,'same request cannot be sent twice while pending');
 assert.match(toast.textContent,/già una richiesta/);
 privacyRows[0].status='resolved';
 gd.state.privacyRequests=[...privacyRows];gd.render();
 assert.match(app.innerHTML,/Conclusa/);
 console.log('PASS: protected paginated personal export and privacy request submission/status');
}
exercise().catch(err=>{console.error(err);process.exitCode=1;});
