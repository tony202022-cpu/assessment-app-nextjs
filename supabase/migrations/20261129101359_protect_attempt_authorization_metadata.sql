-- Preserve existing browser RLS, legacy free entry and progress fields.
-- The role check uses PostgreSQL's effective role, not request-supplied claims.
CREATE FUNCTION public.protect_attempt_authorization_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $guard$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.issuance_policy_id IS NOT NULL
       OR NEW.access_token_id IS NOT NULL
       OR NEW.company_id IS NOT NULL
       OR NEW.is_developer_test IS TRUE THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Attempt authorization metadata is server-controlled';
    END IF;
  ELSIF ROW(NEW.issuance_policy_id, NEW.access_token_id, NEW.company_id,
            NEW.is_developer_test, NEW.user_id, NEW.assessment_id)
        IS DISTINCT FROM
        ROW(OLD.issuance_policy_id, OLD.access_token_id, OLD.company_id,
            OLD.is_developer_test, OLD.user_id, OLD.assessment_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Attempt authorization metadata is server-controlled';
  END IF;
  RETURN NEW;
END
$guard$;

REVOKE ALL ON FUNCTION public.protect_attempt_authorization_metadata()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER protect_attempt_authorization_metadata
BEFORE INSERT OR UPDATE ON public.quiz_attempts
FOR EACH ROW EXECUTE FUNCTION public.protect_attempt_authorization_metadata();
