-- Synthetic backup/restore manifest. Only the disposable CI databases are allowed.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database() NOT IN ('gooddiner_qa','gooddiner_restore_before_qa','gooddiner_restore_after_qa') THEN
  RAISE EXCEPTION 'QA database only';
 END IF;
END $$;
SET timezone TO 'UTC';
CREATE TEMP TABLE gd_qa_manifest(kind text,object_name text,fingerprint text);
DO $manifest$
DECLARE t record; h text;
BEGIN
 FOR t IN SELECT n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','gd_private','gd_studio_private','auth') AND c.relkind IN ('r','p')
 ORDER BY 1,2
 LOOP
  EXECUTE format('SELECT md5(coalesce(string_agg(to_jsonb(x)::text,E''\\n'' ORDER BY to_jsonb(x)::text),'''')) FROM %I.%I x',t.nspname,t.relname) INTO h;
  INSERT INTO gd_qa_manifest VALUES('rows',t.nspname||'.'||t.relname,h);
 END LOOP;
END $manifest$;
INSERT INTO gd_qa_manifest
 SELECT 'table',n.nspname||'.'||c.relname,md5(concat_ws('|',c.relkind,c.relrowsecurity,c.relforcerowsecurity,coalesce(c.relacl::text,''),pg_get_userbyid(c.relowner)))
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','gd_private','gd_studio_private','auth') AND c.relkind IN ('r','p');
INSERT INTO gd_qa_manifest
 SELECT 'column',n.nspname||'.'||c.relname||'.'||a.attname,md5(concat_ws('|',format_type(a.atttypid,a.atttypmod),a.attnotnull,coalesce(pg_get_expr(d.adbin,d.adrelid),''),coalesce(a.attacl::text,'')))
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
 WHERE n.nspname IN ('public','gd_private','gd_studio_private','auth') AND c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped;
INSERT INTO gd_qa_manifest
 SELECT 'function',n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',md5(concat_ws('|',pg_get_functiondef(p.oid),coalesce(p.proacl::text,''),pg_get_userbyid(p.proowner)))
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','gd_private','gd_studio_private','auth') AND p.prokind IN ('f','p');
INSERT INTO gd_qa_manifest
 SELECT 'constraint',n.nspname||'.'||c.relname||'.'||k.conname,md5(pg_get_constraintdef(k.oid)) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','gd_private','gd_studio_private','auth');
INSERT INTO gd_qa_manifest
 SELECT 'trigger',n.nspname||'.'||c.relname||'.'||t.tgname,md5(concat_ws('|',pg_get_triggerdef(t.oid),t.tgenabled)) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','gd_private','gd_studio_private','auth') AND NOT t.tgisinternal;
INSERT INTO gd_qa_manifest
 SELECT 'policy',schemaname||'.'||tablename||'.'||policyname,md5(concat_ws('|',permissive,roles::text,cmd,qual,with_check)) FROM pg_policies WHERE schemaname IN ('public','gd_private','gd_studio_private','auth');
SELECT kind,object_name,fingerprint FROM gd_qa_manifest ORDER BY kind,object_name;
