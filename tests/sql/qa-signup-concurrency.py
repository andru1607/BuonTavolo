"""Only the disposable postgres:17 CI container. No network or live credentials."""
import os
import subprocess
import time

container = os.environ["QA_PG_CONTAINER"]
base = ["docker", "exec", "-i", container, "psql", "-X", "-A", "-t", "-q",
        "-U", "postgres", "-d", "signup_qa", "-v", "ON_ERROR_STOP=1"]

def sql(query):
    r = subprocess.run(base + ["-c", query], text=True, capture_output=True, timeout=15)
    if r.returncode:
        raise AssertionError(r.stderr)
    return r.stdout.strip()

def issue(email, digest):
    proof = sql("set role service_role; select public.gd_issue_signup_receipt('%s','%s');" % (email, digest))
    assert len(proof) == 64 and all(c in '0123456789abcdef' for c in proof)
    return proof

def signup(email, proof):
    return "insert into auth.users(email,raw_user_meta_data) values('%s',jsonb_build_object('gd_signup_receipt','%s'));" % (email, proof)

def race(first, second, *, commit=True, second_error=None, wait=0):
    # First connection holds the transaction open until the second is observed
    # waiting on a PostgreSQL lock. No timing-only claim of concurrency.
    a = subprocess.Popen(base, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, text=True, bufsize=1)
    b = None
    try:
        a.stdin.write("begin; " + first + " select 'READY';\n")
        a.stdin.flush()
        if a.stdout.readline().strip() != "READY":
            raise AssertionError("first transaction did not acquire expected lock")
        b = subprocess.Popen(base + ["-c",
              "set application_name='gd_signup_race_second'; set statement_timeout='12s'; " + second],
              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        deadline = time.monotonic() + 6
        while time.monotonic() < deadline:
            blocked = sql("select exists(select 1 from pg_stat_activity where application_name='gd_signup_race_second' and wait_event_type='Lock');")
            if blocked == "t":
                break
            if b.poll() is not None:
                raise AssertionError("contender finished without waiting on lock")
            time.sleep(.05)
        else:
            raise AssertionError("contender did not wait for database lock")
        if wait:
            time.sleep(wait)
        a.stdin.write(("commit;" if commit else "rollback;") + "\n\\q\n")
        a.stdin.flush()
        a.wait(timeout=10)
        if a.returncode:
            raise AssertionError(a.stderr.read())
        _, error = b.communicate(timeout=14)
        if second_error:
            assert b.returncode != 0 and second_error in error, "unexpected contender outcome: " + error
        else:
            assert b.returncode == 0, error
    finally:
        for proc in (a, b):
            if proc and proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)

def count(email):
    return int(sql("select count(*) from auth.users where email='%s';" % email))

auth_role = "set session authorization supabase_auth_admin; "
email = "race-commit@example.test"
proof = issue(email, "d"*64)
race(auth_role + signup(email, proof), auth_role + signup(email, proof),
     second_error="GOODDINER_SIGNUP_PROOF_INVALID")
assert count(email) == 1
print("PASS: concurrent receipt consumption allows exactly one account")

email = "race-rollback@example.test"
proof = issue(email, "e"*64)
race(auth_role + signup(email, proof), auth_role + signup(email, proof), commit=False)
assert count(email) == 1
print("PASS: rollback releases receipt for exactly one valid retry")

email = "race-expiry@example.test"
proof = issue(email, "1"*64)
sql("update gd_private.signup_captcha_receipts set expires_at=clock_timestamp()+interval '4 seconds' where challenge_hash=repeat('1',64);")
race("do $$begin perform 1 from gd_private.signup_captcha_receipts where challenge_hash=repeat('1',64) for update; end$$;",
     auth_role + signup(email, proof), wait=4.5, second_error="GOODDINER_SIGNUP_PROOF_INVALID")
assert count(email) == 0
print("PASS: receipt that expires while waiting on a row lock cannot create an account")

digest = "2"*64
# Use PERFORM to avoid printing even the synthetic bearer receipt.
race("set role service_role; do $$begin perform public.gd_issue_signup_receipt('race-provider-a@example.test','%s'); end$$;" % digest,
     "set role service_role; do $$begin perform public.gd_issue_signup_receipt('race-provider-b@example.test','%s'); end$$;" % digest,
     second_error="duplicate key")
assert sql("select count(*) from gd_private.signup_captcha_receipts where challenge_hash=repeat('2',64);") == "1"
print("PASS: concurrent provider challenge replay cannot issue two receipts")
