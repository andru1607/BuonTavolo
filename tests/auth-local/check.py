"""Run real local GoTrue HTTP and database integration. Never contacts hosted Auth."""
import json, subprocess, time, urllib.request, urllib.error, urllib.parse, re, html
from email.parser import BytesParser
from email.policy import default
from hashlib import sha256

AUTH = "http://127.0.0.1:19999"
MAIL = "http://127.0.0.1:18025"
PW = "LocalFixtureOnly-123!"
NEW = "LocalFixtureOnly-456!"
# Every HTTP request runs inside the internal Docker network. No ports,
# external redirects, Docker socket mounts, or hosted credentials.
HTTP_CLIENT = r'''
import json, sys, urllib.request, urllib.error
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=urllib.request.build_opener(NoRedirect(),urllib.request.ProxyHandler({}))
args=json.load(sys.stdin)
base={"auth":"http://gd-qa-auth:9999","mail":"http://gd-qa-mail:8025"}[args["service"]]
path=args["path"]
assert path.startswith("/") and not path.startswith("//")
headers={"Content-Type":"application/json"}
if args.get("token"): headers["Authorization"]="Bearer "+args["token"]
body=args.get("body")
req=urllib.request.Request(base+path,data=None if body is None else json.dumps(body).encode(),headers=headers,method=args.get("method"))
try:
    result=opener.open(req,timeout=10)
except urllib.error.HTTPError as error:
    result=error
with result:
    raw=result.read()
    try: data=json.loads(raw) if raw else {}
    except ValueError: data={}
    print(json.dumps([result.status,data,dict(result.headers.items())]))
'''
def request(base,path,body=None,token=None,method=None):
    service={AUTH:"auth",MAIL:"mail"}[base]
    payload=json.dumps(dict(service=service,path=path,body=body,token=token,method=method))
    r=subprocess.run(["docker","exec","-i","gd-qa-http","python","-c",HTTP_CLIENT],input=payload,text=True,capture_output=True,timeout=15)
    assert r.returncode==0, "internal HTTP transport failed: "+service
    return json.loads(r.stdout)

def sql(q, database="signup_qa"):
    r = subprocess.run(["docker","exec","-i","gd-qa-db","psql","-X","-qAt","-U","postgres","-d",database,"-v","ON_ERROR_STOP=1","-c",q], capture_output=True,text=True,timeout=15)
    assert r.returncode == 0, "local SQL failed"
    return r.stdout.strip()
def receipt(email, n):
    digest = sha256(("local-fixture-"+str(n)).encode()).hexdigest()
    result=sql("set role service_role;select public.gd_issue_signup_receipt('%s','%s');"%(email,digest))
    assert re.fullmatch("[a-f0-9]{64}",result)
    return result
def count(email):
    return int(sql("select count(*) from auth.users where email='%s'"%email))
def signup(email, data=None):
    return request(AUTH,"/signup",{"email":email,"password":PW,"data":data or {}})
def login(email,pw=PW):
    return request(AUTH,"/token?grant_type=password",{"email":email,"password":pw})
def require_ok(result,label):
    status,data,_=result
    assert 200<=status<300, label+" status="+str(status)+" code="+str(data.get("error_code",data.get("code","")))
    return data
def require_denied(result,label):
    status,data,_=result
    assert 400<=status<600, label+" unexpectedly succeeded"
    assert not data.get("access_token"), label+" issued token"
def mail_link(email,kind):
    for _ in range(50):
        status,listing,_=request(MAIL,"/api/v1/messages")
        assert status==200
        for row in listing.get("messages",[]):
            if not any(x.get("Address")==email for x in row.get("To",[])):
                continue
            status,msg,_=request(MAIL,"/api/v1/message/"+row["ID"])
            assert status==200
            source=html.unescape((msg.get("HTML") or "")+" "+(msg.get("Text") or ""))
            for link in re.findall(r'http://127\.0\.0\.1:19999/verify\?[^\s"<>]+',source):
                p=urllib.parse.urlsplit(link)
                if urllib.parse.parse_qs(p.query).get("type")==[kind]:
                    assert p.netloc=="127.0.0.1:19999"
                    return p.path+"?"+p.query
        time.sleep(.2)
    raise AssertionError("local email missing for "+kind)

def verify(email,kind):
    status,data,headers=request(AUTH,mail_link(email,kind))
    assert status in (200,302,303), "verification failed "+str(status)
    dest=headers.get("Location","")
    if dest:
        p=urllib.parse.urlsplit(dest)
        assert p.netloc=="127.0.0.1:19999"
        assert not urllib.parse.parse_qs(p.fragment).get("error"), "verification error"
        return urllib.parse.parse_qs(p.fragment).get("access_token",[""])[0]
    return data.get("access_token","")

sql("update gd_private.registration_gate set invite_only_enabled=true,changed_by='auth-qa',reason='Local Auth integration only';")
existing="existing@example.test"
require_ok(signup(existing),"staged registration")
assert count(existing)==1
assert sql("select count(*) from public.profiles p join auth.users u on u.id=p.id where u.email='existing@example.test' and p.role='customer' and p.nickname like 'ospite_%'")=="1"
assert sql("select count(*) from gd_private.privacy_choice_events")=="0", "legacy signup must not fabricate consent"
sql("insert into public.restaurants(id,owner_id,verified_at) select '11111111-1111-4111-8111-111111111111',id,now() from auth.users where email='existing@example.test'")
require_denied(login(existing),"unconfirmed login")
verify(existing,"signup")
require_ok(login(existing),"confirmed login")
sql("update gd_private.signup_captcha_policy set required=true where singleton;")
require_ok(login(existing),"existing account login with registration guard ON")
print("PASS: staged signup, confirmation email, existing login without CAPTCHA")
for email, data in [("missing@example.test",{}),("forged@example.test",{"gd_signup_receipt":"f"*64}),("wrong@example.test",{"gd_signup_receipt":receipt("other@example.test",1)})]:
    require_denied(signup(email,data),"invalid proof")
    assert count(email)==0
assert sql("select count(*) from public.profiles")=="1"
assert sql("select count(*) from gd_private.marketing_signup_sources")=="0"
assert sql("select count(*) from gd_private.privacy_choice_events")=="0"
print("PASS: real Auth rejects direct, forged and wrong-email signups without profile or consent side effects")
email="customer@example.test"
proof=receipt(email,2)
venue="11111111-1111-4111-8111-111111111111"
privacy={"version":"pilot-2026-11-26-v1","terms":True,"privacy":True,"sharing":False}
require_ok(signup(email,{"nickname":"Fixture","role":"merchant","gd_signup_receipt":proof,"gd_privacy_choices":privacy,"gd_marketing_restaurant":venue,"gd_marketing_channel":"flyer"}),"valid signup")
assert count(email)==1
assert sql("select (not(raw_user_meta_data?'gd_signup_receipt'))::text from auth.users where email='%s'"%email)=="true", "receipt persisted after real Auth signup"
assert sql("select raw_user_meta_data->>'nickname' from auth.users where email='%s'"%email)=="Fixture", "ordinary metadata lost"
assert sql("select count(*) from gd_private.signup_captcha_receipts where consumed_at is not null")=="1"
assert sql("select count(*) from public.profiles p join auth.users u on u.id=p.id where u.email='customer@example.test' and p.role='customer' and p.nickname='Fixture'")=="1", "profile or anti-self-promotion contract"
assert sql("select count(*) from gd_private.privacy_choice_events e join auth.users u on u.id=e.user_id where u.email='customer@example.test' and e.terms_ack and e.privacy_ack and not e.sharing_requested and e.notice_version='pilot-2026-11-26-v1'")=="1"
assert sql("select count(*) from gd_private.marketing_signup_sources m join auth.users u on u.id=m.user_id where u.email='customer@example.test' and m.restaurant_id='11111111-1111-4111-8111-111111111111' and m.channel='flyer'")=="1"
print("PASS: actual profile, consent and verified restaurant attribution triggers coexist with signup proof")
require_denied(login(email),"unconfirmed customer login")
verify(email,"signup")
session=require_ok(login(email),"customer login")
assert session.get("access_token")
require_ok(request(AUTH,"/user",{"data":{"nickname":"Updated fixture","gd_signup_receipt":"transient-fixture","gd_invite":"transient-fixture","gd_invite_purpose":"merchant"}},session["access_token"],method="PUT"),"update metadata")
assert sql("select (not(raw_user_meta_data ?| array['gd_signup_receipt','gd_invite','gd_invite_purpose']) and raw_user_meta_data->>'nickname'='Updated fixture')::text from auth.users where email='%s'"%email)=="true", "metadata update retained signup fields or lost nickname"
require_ok(request(AUTH,"/token?grant_type=refresh_token",{"refresh_token":session["refresh_token"]}),"refresh")
print("PASS: valid receipt, metadata stripping, email confirmation, login and refresh")
merchant="merchant@example.test"
inv=sql("select gd_private.create_signup_invite('merchant','auth-qa',24)")
p=receipt(merchant,3)
require_denied(signup(merchant,{"gd_invite_purpose":"merchant","gd_invite":"f"*32,"gd_signup_receipt":p}),"invalid merchant invite")
assert count(merchant)==0
assert sql("select count(*) from public.profiles")=="2", "invalid invite created a profile"
assert sql("select count(*) from gd_private.marketing_signup_sources")=="1"
assert sql("select count(*) from gd_private.privacy_choice_events")=="1"
require_ok(signup(merchant,{"gd_invite_purpose":"merchant","gd_invite":inv,"gd_signup_receipt":p,"gd_merchant_referrer":venue,"gd_privacy_choices":{**privacy,"sharing":True},"role":"merchant"}),"merchant signup")
assert count(merchant)==1
assert sql("select (not(raw_user_meta_data ?| array['gd_signup_receipt','gd_invite','gd_invite_purpose']))::text from auth.users where email='%s'"%merchant)=="true", "merchant signup metadata not sanitized"
assert sql("select count(*) from gd_private.signup_invites i join auth.users u on u.id=i.used_by where u.email='%s' and i.used_at is not null"%merchant)=="1"
assert sql("select count(*) from public.profiles p join auth.users u on u.id=p.id where u.email='merchant@example.test' and p.role='customer'")=="1", "merchant signup bypassed review"
assert sql("select count(*) from gd_private.marketing_signup_sources m join auth.users u on u.id=m.user_id where u.email='merchant@example.test' and m.channel='merchant'")=="1"
assert sql("select count(*) from gd_private.privacy_choice_events e join auth.users u on u.id=e.user_id where u.email='merchant@example.test' and e.sharing_requested")=="1"
assert sql("select count(*) from public.profiles")=="3"
assert sql("select count(*) from gd_private.marketing_signup_sources")=="2"
assert sql("select count(*) from gd_private.privacy_choice_events")=="2"
print("PASS: invited merchant remains customer until review, attribution and consent recorded once")
verify(merchant,"signup")
require_ok(login(merchant),"merchant login")
print("PASS: real Auth merchant invitation and rollback")
time.sleep(1.1)
require_ok(request(AUTH,"/recover",{"email":existing}),"recovery request")
token=verify(existing,"recovery")
assert token,"recovery verification returned no access token"
require_ok(request(AUTH,"/user",{"password":NEW},token,method="PUT"),"update password")
require_denied(login(existing),"old password")
require_ok(login(existing,NEW),"new password")
print("PASS: recovery email and password reset without CAPTCHA")
# Rehearse the exact operator transition on the disposable database.
from pathlib import Path
def transition(expected,target,reason):
    script=Path("database/set_signup_captcha_policy.sql").read_text()
    prefix="set gooddiner.expected_signup_policy='%s';set gooddiner.target_signup_policy='%s';set gooddiner.signup_policy_change_reason='%s';\n"%(expected,target,reason)
    return subprocess.run(["docker","exec","-i","gd-qa-db","psql","-X","-qAt","-U","postgres","-d","signup_qa","-v","ON_ERROR_STOP=1"],input=prefix+script,text=True,capture_output=True,timeout=25)
def snapshot():
    return sql("select jsonb_build_array((select count(*) from auth.users),(select count(*) from public.profiles),(select count(*) from gd_private.privacy_choice_events),(select count(*) from gd_private.marketing_signup_sources),(select count(*) from gd_private.signup_invites),(select count(*) from gd_private.signup_captcha_receipts))::text")
before=snapshot()
assert transition("required","staged","QA rollback rehearsal").returncode==0
assert snapshot()==before, "policy transition modified existing records"
assert transition("required","staged","QA stale state rehearsal").returncode!=0
assert sql("select count(*) from gd_private.signup_captcha_policy_audit")=="1"
require_ok(login(existing,NEW),"existing login after rollback")
require_denied(signup("rollback-invalid-invite@example.test",{"gd_invite_purpose":"merchant","gd_invite":"f"*32}),"rollback keeps merchant invite validation")
assert count("rollback-invalid-invite@example.test")==0
require_ok(signup("rollback-customer@example.test"),"staged rollback permits ordinary customer")
assert count("rollback-customer@example.test")==1
assert transition("staged","required","QA restore enforcement").returncode==0
require_denied(signup("reenforced@example.test"),"restored proof guard")
assert count("reenforced@example.test")==0
require_ok(login(existing,NEW),"existing login after enforcement restored")
assert sql("select count(*) from gd_private.signup_captcha_policy_audit where previous_required<>new_required")=="2"
assert sql("select count(*) from gd_private.registration_gate where not is_open and invite_only_enabled")=="1"
print("PASS: reversible operator policy transition, stale-state refusal, audit, preserved records and merchant invitation rules")
# Real TOTP enrollment and challenge on a disposable account only.
import base64,hmac,struct
def jwt_claims(token):
    payload=token.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(payload+"="*(-len(payload)%4)))
def totp(secret):
    key=base64.b32decode(secret.upper()+"="*(-len(secret)%8))
    counter=int(time.time())//30
    digest=hmac.new(key,struct.pack(">Q",counter),"sha1").digest()
    off=digest[-1]&15
    return str((struct.unpack(">I",digest[off:off+4])[0]&0x7fffffff)%1000000).zfill(6)
def current_code(secret):
    if time.time()%30>25: time.sleep(31-time.time()%30)
    return totp(secret)
factor_session=require_ok(login(email),"MFA fixture login")
assert jwt_claims(factor_session["access_token"]).get("aal")=="aal1"
factor=require_ok(request(AUTH,"/factors",{"factor_type":"totp","friendly_name":"QA authenticator"},factor_session["access_token"]),"TOTP enrollment")
fid=factor["id"]; secret=factor["totp"]["secret"]
assert re.fullmatch(r"[a-f0-9-]{36}",fid)
def challenge(token):
    return require_ok(request(AUTH,"/factors/"+fid+"/challenge",{},token),"MFA challenge")["id"]
def verify_factor(token,cid,code):
    return request(AUTH,"/factors/"+fid+"/verify",{"challenge_id":cid,"code":code},token)
c=challenge(factor_session["access_token"]);code=current_code(secret)
wrong=str((int(code)+1)%1000000).zfill(6)
require_denied(verify_factor(factor_session["access_token"],c,wrong),"wrong MFA code")
c=challenge(factor_session["access_token"])
elevated=require_ok(verify_factor(factor_session["access_token"],c,current_code(secret)),"valid MFA code")
assert jwt_claims(elevated["access_token"]).get("aal")=="aal2","MFA did not issue AAL2"
assert sql("select count(*) from auth.mfa_factors where id='%s' and status='verified'"%fid)=="1"
require_denied(verify_factor(elevated["access_token"],c,current_code(secret)),"replayed MFA challenge")
aal1=require_ok(login(email),"fresh password login")
assert jwt_claims(aal1["access_token"]).get("aal")=="aal1"
require_denied(request(AUTH,"/factors/"+fid,None,aal1["access_token"],method="DELETE"),"AAL1 cannot remove verified factor")
print("PASS: real TOTP wrong code refused, valid enrollment elevates AAL2, replay denied, fresh login AAL1, AAL1 factor removal denied")
# Test complete logical restore of the disposable Auth database, not production.
def dbcmd(*args):
    r=subprocess.run(["docker","exec","gd-qa-db",*args],capture_output=True,timeout=60)
    assert r.returncode==0,"isolated database restore command failed: "+args[0]
def manifest(database):
    q="select jsonb_build_array((select count(*) from auth.users),(select count(*) from auth.identities),(select count(*) from auth.mfa_factors),(select count(*) from public.profiles),(select count(*) from gd_private.privacy_choice_events),(select count(*) from gd_private.signup_captcha_policy_audit),(select required from gd_private.signup_captcha_policy where singleton),(select md5(string_agg(n.nspname||'.'||p.oid::regprocedure::text||':'||md5(pg_get_functiondef(p.oid)),',' order by n.nspname,p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('gd_private','public','auth') and p.prokind='f' and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')),(select md5(string_agg(n.nspname||'.'||c.relname||':'||t.tgname||':'||pg_get_triggerdef(t.oid),',' order by n.nspname,c.relname,t.tgname)) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('gd_private','public','auth') and not t.tgisinternal))::text"
    return sql(q,database)
before_restore=manifest("signup_qa")
dbcmd("pg_dump","-U","postgres","-Fc","-d","signup_qa","-f","/tmp/gd-synthetic-auth.dump")
dbcmd("createdb","-U","postgres","signup_qa_restore")
dbcmd("pg_restore","-U","postgres","--exit-on-error","-d","signup_qa_restore","/tmp/gd-synthetic-auth.dump")
assert manifest("signup_qa_restore")==before_restore,"restored Auth/profile/trigger manifest differs"
assert sql("select count(*) from auth.mfa_factors where id='%s' and status='verified'"%fid,"signup_qa_restore")=="1"
dbcmd("rm","-f","/tmp/gd-synthetic-auth.dump")
print("PASS: real isolated Auth database pg_dump/pg_restore, user/identity/MFA/profile/consent/guard manifest identical")
require_ok(request(AUTH,"/factors/"+fid,None,elevated["access_token"],method="DELETE"),"AAL2 removes own fixture factor")
assert sql("select count(*) from auth.mfa_factors where id='%s'"%fid)=="0"
print("PASS: AAL2 factor removal; not production administrator lost-device recovery")
print("LOCAL_AUTH_SUMMARY real GoTrue, real PostgreSQL, local SMTP, local TOTP and synthetic restore; no hosted accounts or live Cloudflare")
