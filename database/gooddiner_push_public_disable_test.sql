-- Production-only. Never apply to GoodDiner QA: it retains diagnostics.
-- Exact precondition protects unrelated changes to the shared device RPC.
do $migration$
declare original text; patched text; start_at integer; end_at integer;
begin
 select pg_get_functiondef('public.gooddiner_push_device(text,jsonb)'::regprocedure) into original;
 if md5(original) <> '49064be66edc5a9e0baab40a75ad73bb' then
  raise exception 'Unexpected push device RPC revision; review before deployment';
 end if;
 start_at := strpos(original, ' elsif p_action=''test'' then');
 end_at := strpos(original, ' elsif p_action=''status'' then');
 if start_at < 1 or end_at <= start_at then raise exception 'Push test branch not found'; end if;
 patched := left(original,start_at-1) || E' elsif p_action=''test'' then\n  raise exception ''TEST_NON_DISPONIBILE'';\n' || substr(original,end_at);
 execute patched;
end
$migration$;
