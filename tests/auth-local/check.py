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

def sql(q):
    r = subprocess.run(["docker","exec","-i","gd-qa-db","psql","-X","-qAt","-U","postgres","-d","signup_qa","-v","ON_ERROR_STOP=1","-c",q], capture_output=True,text=True,timeout=15)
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
require_denied(login(existing),"unconfirmed login")
verify(existing,"signup")
require_ok(login(existing),"confirmed login")
sql("update gd_private.signup_captcha_policy set required=true where singleton;")
require_ok(login(existing),"existing account login with registration guard ON")
print("PASS: staged signup, confirmation email, existing login without CAPTCHA")
for email, data in [("missing@example.test",{}),("forged@example.test",{"gd_signup_receipt":"f"*64}),("wrong@example.test",{"gd_signup_receipt":receipt("other@example.test",1)})]:
    require_denied(signup(email,data),"invalid proof")
    assert count(email)==0
print("PASS: real Auth rejects direct, forged and wrong-email signups")
email="customer@example.test"
proof=receipt(email,2)
require_ok(signup(email,{"nickname":"Fixture","gd_signup_receipt":proof}),"valid signup")
assert count(email)==1
assert sql("select (not(raw_user_meta_data?'gd_signup_receipt'))::text from auth.users where email='%s'"%email)=="true", "receipt persisted after real Auth signup"
assert sql("select raw_user_meta_data->>'nickname' from auth.users where email='%s'"%email)=="Fixture", "ordinary metadata lost"
assert sql("select count(*) from gd_private.signup_captcha_receipts where consumed_at is not null")=="1"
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
require_ok(signup(merchant,{"gd_invite_purpose":"merchant","gd_invite":inv,"gd_signup_receipt":p}),"merchant signup")
assert count(merchant)==1
assert sql("select (not(raw_user_meta_data ?| array['gd_signup_receipt','gd_invite','gd_invite_purpose']))::text from auth.users where email='%s'"%merchant)=="true", "merchant signup metadata not sanitized"
assert sql("select count(*) from gd_private.signup_invites i join auth.users u on u.id=i.used_by where u.email='%s' and i.used_at is not null"%merchant)=="1"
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
print("LOCAL_AUTH_SUMMARY real GoTrue, real PostgreSQL, local SMTP; no hosted accounts or live Cloudflare")
