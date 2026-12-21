import os,subprocess,concurrent.futures
cid=os.environ["QA_PG_CONTAINER"]
def psql(q):
 return subprocess.run(["docker","exec",cid,"psql","-X","-qAt","-U","postgres","-d","gooddiner_booking_qa","-v","ON_ERROR_STOP=1","-c",q],capture_output=True,text=True,timeout=35)
def booking(i):
 return psql("BEGIN; INSERT INTO gd_private.bookings(restaurant_id,customer_id,starts_at,party) VALUES(md5('qa-venue-3')::uuid,md5('qa-burst-%s')::uuid,public.qa_start(5),2); SELECT pg_sleep(.1); COMMIT;"%i)
with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex: results=list(ex.map(booking,range(12)))
assert sum(r.returncode==0 for r in results)==5, "burst exceeded capacity or rejected available covers"
assert all(r.returncode==0 or "BOOKING_SLOT_FULL" in r.stderr for r in results)
assert psql("select count(*)||':'||sum(party) from gd_private.bookings where restaurant_id=md5('qa-venue-3')::uuid and starts_at=public.qa_start(5)").stdout.strip()=="5:10"
# Exact production duplicate index; repeated same customer and slot with remaining capacity.
r=psql("CREATE UNIQUE INDEX gd_booking_duplicate ON gd_private.bookings (customer_id,restaurant_id,starts_at) WHERE status IN ('pending','confirmed');")
assert r.returncode==0
q="insert into gd_private.bookings(restaurant_id,customer_id,starts_at,party) values(md5('qa-venue-3')::uuid,md5('qa-double-submit')::uuid,public.qa_start(6),2);"
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex: doubles=list(ex.map(lambda _:psql(q),range(2)))
assert sum(r.returncode==0 for r in doubles)==1
assert all(r.returncode==0 or "gd_booking_duplicate" in r.stderr for r in doubles)
assert psql("select count(*) from gd_private.bookings where customer_id=md5('qa-double-submit')::uuid").stdout.strip()=="1"
print("PASS: 12 concurrent booking attempts, 5 accepted/7 capacity-rejected, duplicate submission single committed row")
