-- QA ONLY: extracted pre-existing draft; not an approved migration.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
BEGIN;
ALTER TABLE public.reviews ADD COLUMN courtesy_score integer, ADD COLUMN punctuality_score integer, ADD COLUMN behavior_score integer;
ALTER TABLE public.reviews ADD CONSTRAINT reviews_criteria_consistent CHECK (
 (courtesy_score IS NULL AND punctuality_score IS NULL AND behavior_score IS NULL)
 OR (courtesy_score IS NOT NULL AND punctuality_score IS NOT NULL AND behavior_score IS NOT NULL
 AND courtesy_score BETWEEN 1 AND 10 AND punctuality_score BETWEEN 1 AND 10 AND behavior_score BETWEEN 1 AND 10
 AND rating = (courtesy_score + punctuality_score + behavior_score + 1)/3));
CREATE FUNCTION public.publish_guest_review_criteria(p_visit_id uuid,p_courtesy integer,p_punctuality integer,p_behavior integer,p_comment text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE new_review uuid;
BEGIN
 IF auth.uid() IS NULL OR p_courtesy IS NULL OR p_punctuality IS NULL OR p_behavior IS NULL
 OR p_courtesy NOT BETWEEN 1 AND 10 OR p_punctuality NOT BETWEEN 1 AND 10 OR p_behavior NOT BETWEEN 1 AND 10 THEN
  RAISE EXCEPTION 'RECENSIONE_NON_VALIDA';
 END IF;
 new_review := public.publish_guest_review(p_visit_id,(p_courtesy+p_punctuality+p_behavior+1)/3,p_comment);
 UPDATE public.reviews SET courtesy_score=p_courtesy,punctuality_score=p_punctuality,behavior_score=p_behavior WHERE id=new_review AND rater_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'RECENSIONE_NON_VALIDA'; END IF;
 RETURN new_review;
END;
$function$;
REVOKE ALL ON FUNCTION public.publish_guest_review_criteria(uuid,integer,integer,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_guest_review_criteria(uuid,integer,integer,integer,text) TO authenticated;
COMMIT;
