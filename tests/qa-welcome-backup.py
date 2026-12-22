#!/usr/bin/env python3
"""Encrypted logical backup/restore of the disposable reward fixture; no hosted keys or artifacts."""
import hashlib, json, os, re, secrets, subprocess, tempfile
from pathlib import Path
C=os.environ.get("QA_PG_CONTAINER","")
assert re.fullmatch(r"[a-f0-9]{12,64}",C),"missing fixture container"
SOURCE="gooddiner_welcome_qa"
DEST="gooddiner_welcome_restore"
def cmd(args,data=None,ok=True):
    p=subprocess.run(args,input=data,capture_output=True,timeout=60)
    if ok: assert p.returncode==0,"fixture command failed: "+str(args[0])+" "+p.stderr.decode(errors="replace")[-350:]
    return p
def db(*args,data=None,ok=True):
    return cmd(["docker","exec","-i",C,*args],data,ok)
def sql(q,d=SOURCE,ok=True):
    return db("psql","-X","-qAt","-U","postgres","-d",d,"-v","ON_ERROR_STOP=1","-c",q,ok=ok)
def read(q,d=SOURCE): return sql(q,d).stdout.decode().strip()
def digest(data): return hashlib.sha256(data).hexdigest()
assert read("select current_database()")==SOURCE
assert read("select allocated_slots from gd_private.welcome_program;")=="500","run after quota race fixture"
# Data digests, including references and codes, never emitted to the log.
tables=read("""select coalesce(json_agg(format('%I.%I',schemaname,tablename) order by schemaname,tablename),'[]') from pg_tables where schemaname in ('public','gd_private','auth');""")
table_names=json.loads(tables)
assert "gd_private.welcome_awards" in table_names and "public.vouchers" in table_names
assert all(re.fullmatch(r"(public|gd_private|auth)\.[a-z_][a-z_0-9]*",n) for n in table_names)
def manifest(d):
    out={}
    for t in table_names:
        payload=sql("select row_to_json(x)::text from "+t+" x order by row_to_json(x)::text;",d).stdout
        out[t]=digest(payload)
    # Restore retains ACLs, RLS flags/policies, function bodies, constraints, indexes and triggers.
    catalog=[
    """select n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,coalesce((select string_agg(format('%s:%s:%s:%s',a.grantor,a.grantee,a.privilege_type,a.is_grantable),',' order by a.grantor,a.grantee,a.privilege_type,a.is_grantable) from aclexplode(coalesce(c.relacl,acldefault(case when c.relkind='S' then 'S'::"char" else 'r'::"char" end,c.relowner))) a),''),pg_get_userbyid(c.relowner) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','gd_private','auth') and c.relkind in ('r','p','v','S') order by 1,2;""",
    """select n.nspname,p.oid::regprocedure::text,p.prosecdef,coalesce((select string_agg(format('%s:%s:%s:%s',a.grantor,a.grantee,a.privilege_type,a.is_grantable),',' order by a.grantor,a.grantee,a.privilege_type,a.is_grantable) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a),''),pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','gd_private','auth') and p.prokind='f' order by 1,2;""",
    """select schemaname,tablename,policyname,permissive,roles::text,cmd,qual,with_check from pg_policies where schemaname in ('public','gd_private','auth') order by 1,2,3;""",
    """select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid),t.tgenabled from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','gd_private','auth') and not t.tgisinternal order by 1,2,3;""",
    """select n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid) from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','gd_private','auth') order by 1,2,3;""",
    """select schemaname,tablename,indexname,indexdef from pg_indexes where schemaname in ('public','gd_private','auth') order by 1,2,3;"""
    ]
    for i,q in enumerate(catalog): out["catalog-"+str(i)]=digest(sql(q,d).stdout)
    return out
before=manifest(SOURCE)
assert read("select count(*) from pg_database where datname='"+DEST+"'")=="0"
# Backup is binary, kept in memory only. GPG uses a randomly generated ephemeral key.
dump=db("pg_dump","-U","postgres","-Fc","-d",SOURCE).stdout
assert dump.startswith(b"PGDMP") and len(dump)>100
with tempfile.TemporaryDirectory(prefix="gd-recovery-") as tmp:
    os.chmod(tmp,0o700)
    home=Path(tmp)/"gpg";home.mkdir(mode=0o700)
    key=Path(tmp)/"key";key.write_text(secrets.token_hex(32)+"\n");key.chmod(0o600)
    wrong=Path(tmp)/"wrong";wrong.write_text(secrets.token_hex(32)+"\n");wrong.chmod(0o600)
    def gpg(args,data,keyfile=key,ok=True):
        return cmd(["gpg","--homedir",str(home),"--batch","--yes","--pinentry-mode","loopback","--no-symkey-cache","--passphrase-file",str(keyfile),*args],data,ok)
    encrypted=gpg(["--symmetric","--cipher-algo","AES256","--s2k-digest-algo","SHA256","--compress-algo","none","--output","-"],dump).stdout
    assert encrypted and encrypted!=dump and not encrypted.startswith(b"PGDMP")
    print("PASS BACKUP encrypted synthetic logical archive")
    assert gpg(["--decrypt"],encrypted,wrong,False).returncode!=0
    # Mutate ciphertext near its end; require integrity failure before restore.
    corrupt=bytearray(encrypted);corrupt[-16]^=1
    assert gpg(["--decrypt"],bytes(corrupt),key,False).returncode!=0
    print("PASS BACKUP wrong key and corrupted ciphertext rejected before restore")
    decrypted=gpg(["--decrypt"],encrypted).stdout
    assert digest(decrypted)==digest(dump)
    db("createdb","-U","postgres",DEST)
    assert read("select current_database()",DEST)==DEST
    db("pg_restore","-U","postgres","--exit-on-error","--single-transaction","-d",DEST,data=decrypted)
    after=manifest(DEST)
    differences=sorted(k for k in before.keys()|after.keys() if before.get(k)!=after.get(k))
    assert not differences,"restored data/security manifest differs: "+", ".join(differences)
    print("PASS BACKUP separate database restored with identical table and security manifests")
    assert read("select allocated_slots from gd_private.welcome_program;",DEST)=="500"
    assert read("select count(*) from public.vouchers where status='available';",DEST)=="1"
    assert read("select count(*) from gd_private.welcome_awards where redeemed_at is not null;",DEST)=="1"
    assert read("select count(*) from gd_private.welcome_award_visits;",DEST)=="15"
    print("PASS BACKUP quota, legacy voucher, redemption and visit proofs preserved")
    assert read("select has_table_privilege('authenticated','gd_private.welcome_awards','select')::text;",DEST)=="false"
    assert read("select has_function_privilege('anon','public.gooddiner_welcome_progress_qa()','execute')::text;",DEST)=="false"
    q="""set role authenticated;
    select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',false);
    select set_config('request.jwt.claim.session_id','20000000-0000-4000-8000-000000000004',false);
    select public.gooddiner_welcome_progress_qa();"""
    p=json.loads(read(q,DEST).splitlines()[-1])
    assert p["threshold"]==10 and len(p["awards"])==2 and any(a["status"]=="redeemed" for a in p["awards"])
    assert sql("set role anon;select public.gooddiner_welcome_progress_qa();",DEST,False).returncode!=0
    print("PASS BACKUP restored RPC works for owner, anonymous access denied")
    assert manifest(SOURCE)==before,"source fixture changed during recovery"
    print("PASS BACKUP original database unchanged")
    db("dropdb","-U","postgres",DEST)
    del dump,decrypted,encrypted,corrupt
print("WELCOME_BACKUP_PASS six checks, disposable database and ephemeral key; no offsite/live backup")
