import os,subprocess,concurrent.futures,time
cid=os.environ["QA_PG_CONTAINER"]
def psql(q,timeout=35):
 return subprocess.run(["docker","exec",cid,"psql","-X","-qAt","-U","postgres","-d","gooddiner_abuse_qa","-v","ON_ERROR_STOP=1","-c",q],capture_output=True,text=True,timeout=timeout)
def auth(actor,sql):
 return "begin; select set_config('request.jwt.claim.sub',md5('%s')::uuid::text,true);set local role authenticated;%s;commit;"%(actor,sql)
def race(n,call,limit,error):
 with concurrent.futures.ThreadPoolExecutor(max_workers=n) as pool: rows=list(pool.map(call,range(n)))
 assert sum(r.returncode==0 for r in rows)==limit,"unexpected successful request count"
 assert all(r.returncode==0 or error in r.stderr for r in rows),"unexpected rejection"
race(12,lambda _:psql(auth("customer-a","select public.issue_guest_qr()")),5,"TROPPE_RICHIESTE_QR")
assert psql("select count(*) from gd_private.visit_tokens where customer_id=md5('customer-a')::uuid").stdout.strip()=="5"
assert psql(auth("customer-b","select public.issue_guest_qr()")).returncode==0
assert "ACCESSO_CLIENTE_RICHIESTO" in psql(auth("merchant-a","select public.issue_guest_qr()")).stderr
print("PASS QR parallel quota, separate accounts, merchant exclusion")
race(8,lambda i:psql(auth("customer-a","select public.gooddiner_venue_reviews('report',jsonb_build_object('review_id',md5('review-%s')::uuid,'message','Synthetic reason'))"%(i+1))),5,"TROPPE_SEGNALAZIONI")
assert psql("select count(*) from gd_private.venue_review_reports where reporter_id=md5('customer-a')::uuid").stdout.strip()=="5"
print("PASS concurrent report quota across distinct review rows")
assert psql("insert into gd_private.visit_tokens(id,customer_id,expires_at) values(md5('locked-token')::uuid,md5('customer-b')::uuid,clock_timestamp()+interval '5 seconds')").returncode==0
with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
 holder=pool.submit(psql,"begin;select id from gd_private.visit_tokens where id=md5('locked-token')::uuid for update;select pg_advisory_xact_lock(9465);select pg_sleep(7);commit;")
 for _ in range(50):
  if psql("select pg_try_advisory_lock(9465)").stdout.strip()=="f": break
  time.sleep(.05)
 else: raise AssertionError("row holder did not start")
 assert psql("select (expires_at>clock_timestamp()) from gd_private.visit_tokens where id=md5('locked-token')::uuid").stdout.strip()=="t"
 result=psql(auth("merchant-a","select public.checkin_guest('GD1:'||md5('locked-token')::uuid::text,md5('venue-a')::uuid)"))
 assert holder.result().returncode==0
 assert result.returncode!=0 and "QR_SCADUTO_O_UTILIZZATO" in result.stderr
assert psql("select count(*) from public.visits").stdout.strip()=="0"
assert psql("select (consumed_at is null) from gd_private.visit_tokens where id=md5('locked-token')::uuid").stdout.strip()=="t"
print("PASS expired QR while waiting for row lock, no visit or consumption")
