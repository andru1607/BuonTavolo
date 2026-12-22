#!/usr/bin/env bash
set -euo pipefail
# No project references, hosted keys, SMTP credentials or production endpoints.
# Pull exact versions before creating an internal, isolated network.
docker pull postgres:17
docker pull supabase/gotrue:v2.199.0
docker pull postgrest/postgrest:v16.7
docker pull axllent/mailpit:v1.30.0
docker pull python:3.12-slim
docker network create --internal gd-qa-auth-net
docker run -d --name gd-qa-http --network gd-qa-auth-net --cap-drop ALL --security-opt no-new-privileges python:3.12-slim sleep infinity
docker run -d --name gd-qa-db --network gd-qa-auth-net \
  -e POSTGRES_PASSWORD=fixture_local_db_only -e POSTGRES_DB=signup_qa postgres:17
db_ready=false
for attempt in $(seq 1 60); do
  if docker exec -e PGPASSWORD=fixture_local_db_only gd-qa-db psql -h 127.0.0.1 -X -U postgres -d signup_qa -Atqc 'select 1' 2>/dev/null | grep -qx 1; then db_ready=true; break; fi
  sleep 1
done
if [ "$db_ready" != true ]; then echo 'FAIL: isolated signup_qa database not ready'; docker logs gd-qa-db --tail 30; exit 1; fi
docker exec -i gd-qa-db psql -X -U postgres -d signup_qa -v ON_ERROR_STOP=1 < tests/auth-local/bootstrap.sql
docker run -d --name gd-qa-mail --network gd-qa-auth-net axllent/mailpit:v1.30.0
docker run -d --name gd-qa-auth --network gd-qa-auth-net \
  -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 \
  -e API_EXTERNAL_URL=http://127.0.0.1:19999 \
  -e GOTRUE_SITE_URL=http://127.0.0.1:19999 \
  -e GOTRUE_DB_DRIVER=postgres \
  -e GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:fixture_local_auth_only@gd-qa-db:5432/signup_qa \
  -e GOTRUE_DB_NAMESPACE=auth \
  -e GOTRUE_JWT_SECRET=fixture-local-jwt-key-never-used-outside-ci-0123456789 \
  -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated \
  -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_JWT_EXP=3600 \
  -e GOTRUE_DISABLE_SIGNUP=false -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true \
  -e GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=false -e GOTRUE_MAILER_AUTOCONFIRM=false \
  -e GOTRUE_SMTP_HOST=gd-qa-mail -e GOTRUE_SMTP_PORT=1025 \
  -e GOTRUE_SMTP_ADMIN_EMAIL=auth@example.test -e GOTRUE_SMTP_SENDER_NAME=GoodDiner-QA \
  -e GOTRUE_SMTP_MAX_FREQUENCY=1s -e GOTRUE_RATE_LIMIT_EMAIL_SENT=100 \
  -e GOTRUE_MAILER_URLPATHS_CONFIRMATION=/verify -e GOTRUE_MAILER_URLPATHS_RECOVERY=/verify \
  -e GOTRUE_MFA_TOTP_ENROLL_ENABLED=true -e GOTRUE_MFA_TOTP_VERIFY_ENABLED=true \
  -e GOTRUE_SECURITY_CAPTCHA_ENABLED=false supabase/gotrue:v2.199.0
ready=false
for attempt in $(seq 1 90); do
  if docker exec gd-qa-http python -c "import urllib.request; assert urllib.request.urlopen('http://gd-qa-auth:9999/health',timeout=2).status==200" >/dev/null 2>&1; then ready=true; break; fi
  if [ "$(docker inspect -f '{{.State.Running}}' gd-qa-auth)" != true ]; then docker logs gd-qa-auth --tail 60; exit 1; fi
  sleep 1
done
if [ "$ready" != true ]; then echo 'FAIL: internal Auth health endpoint unreachable'; docker logs gd-qa-auth --tail 60; exit 1; fi
echo 'PASS: real Auth health endpoint reachable from isolated HTTP client'
docker exec -i gd-qa-db psql -X -U postgres -d signup_qa -v ON_ERROR_STOP=1 < tests/auth-local/after-auth.sql
for f in gooddiner_registration_gate.sql gooddiner_invite_only_beta.sql gooddiner_customer_signup_merchant_invite.sql gooddiner_signup_captcha.sql; do
  docker exec -i gd-qa-db psql -X -U postgres -d signup_qa -v ON_ERROR_STOP=1 < "database/$f"
done
docker exec -i gd-qa-db psql -X -U postgres -d signup_qa -v ON_ERROR_STOP=1 < tests/auth-local/live-trigger-contract.sql
python3 tests/auth-local/check.py
