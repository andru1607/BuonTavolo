-- QA hosted candidate only. Do not apply to production without separate approval.
-- Exact reviewed function fingerprint; preserve owner, grants, signature and other branches.
do $patch$
declare original text; revised text;
begin
 if to_regnamespace('gd_qa') is null then raise exception 'QA_ONLY';end if;
 select pg_get_functiondef('public.gooddiner_push_device(text,jsonb)'::regprocedure) into original;
 if md5(original) <> '49064be66edc5a9e0baab40a75ad73bb' then raise exception 'PUSH_BASELINE_CHANGED';end if;
 revised:=replace(original,
 $old$if cfg.public_key is null or cfg.worker_last_at<now()-interval '15 minutes' then$old$,
 $new$if cfg.public_key is null or cfg.secret_id is null or not coalesce(cfg.worker_last_at>now()-interval '15 minutes',false) then$new$);
 revised:=replace(revised,
 $old$cfg.public_key is not null and coalesce(cfg.worker_last_at>now()-interval '15 minutes',false)$old$,
 $new$cfg.public_key is not null and cfg.secret_id is not null and coalesce(cfg.worker_last_at>now()-interval '15 minutes',false)$new$);
 if revised=original or strpos(revised,$check$cfg.secret_id is null or not coalesce$check$)=0 or strpos(revised,$check$cfg.secret_id is not null and coalesce$check$)=0 then raise exception 'PUSH_PATCH_MISMATCH';end if;
 execute revised;
end $patch$;
