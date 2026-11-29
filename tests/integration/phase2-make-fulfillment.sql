-- Local-only model of Make scenario 6160003. Injected failure follows the
-- company insert. The separate statements intentionally model autocommit.
BEGIN;
CREATE FUNCTION pg_temp.fulfill(p_link text, p_email text, p_stop boolean DEFAULT false)
RETURNS TABLE(company_id uuid, access_token text)
LANGUAGE plpgsql AS $$
DECLARE
  account uuid;
  token text := 'mri_individual_' || gen_random_uuid()::text;
  label text;
  ledger_label text;
BEGIN
  CASE p_link
    WHEN 'SYNTHETIC_PAYMENT_LINK_EN' THEN
      label := 'Sales MRI Individual EN - 1 Credit';
      ledger_label := label;
    WHEN 'SYNTHETIC_PAYMENT_LINK_AR' THEN
      label := 'Outdor Sales MRI Individual AR 1 credit Stripe';
      ledger_label := 'Stripe IND AR Outdoor Sales MRI - 1 Credit';
    ELSE RETURN;
  END CASE;
  INSERT INTO public.companies(name, billing_email, credits_balance)
    VALUES(label, p_email, 1) RETURNING id INTO account;
  IF p_stop THEN RETURN QUERY SELECT account, NULL::text; RETURN; END IF;
  INSERT INTO public.access_tokens(company_id, token_string, assessment_type, is_used)
    VALUES(account, token, 'outdoor_sales_mri', false);
  INSERT INTO public.credit_transactions(company_id, amount, description)
    VALUES(account, 1, ledger_label);
  RETURN QUERY SELECT account, token;
END $$;

DO $$
DECLARE
  locale text;
  buyer text := gen_random_uuid()::text || '@example.invalid';
  identity uuid := gen_random_uuid();
  link text;
  issued record;
  started record;
  resumed record;
BEGIN
  FOREACH locale IN ARRAY ARRAY['en', 'ar'] LOOP
    identity := gen_random_uuid();
    buyer := identity::text || '@example.invalid';
    INSERT INTO auth.users(id, email) VALUES(identity, buyer);
    link := 'SYNTHETIC_PAYMENT_LINK_' || upper(locale);
    SELECT * INTO STRICT issued FROM pg_temp.fulfill(link, buyer);
    SELECT * INTO STRICT started FROM public.start_assessment_with_credit(
      issued.access_token, 'outdoor-mri', locale, 'Synthetic Buyer', '', buyer, identity);
    SELECT * INTO STRICT resumed FROM public.start_assessment_with_credit(
      issued.access_token, 'outdoor-mri', locale, 'Synthetic Buyer', '', buyer, identity);
    IF started.credits_remaining <> 0 OR resumed.attempt_id IS DISTINCT FROM started.attempt_id
       OR (SELECT count(*) FROM public.credit_transactions
           WHERE company_id = issued.company_id AND amount = -1) <> 1
       OR NOT EXISTS (SELECT 1 FROM public.quiz_attempts
           WHERE id = started.attempt_id AND user_id = identity AND language = locale
             AND issuance_policy_id IS NULL AND access_token_id IS NOT NULL)
    THEN RAISE EXCEPTION 'Legacy redemption or repeat-start invariant failed'; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_temp.fulfill('UNKNOWN_LINK', buyer)) THEN
    RAISE EXCEPTION 'Unknown payment link was accepted';
  END IF;
  -- The export shows a payment-link filter, but no status or event ID guard.
  -- These calls characterize what replay and partial retry do if admitted.
  BEGIN
    PERFORM pg_temp.fulfill('SYNTHETIC_PAYMENT_LINK_AR', buyer);
    RAISE EXCEPTION 'Replay was unexpectedly accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  buyer := gen_random_uuid()::text || '@example.invalid';
  SELECT * INTO STRICT issued FROM pg_temp.fulfill('SYNTHETIC_PAYMENT_LINK_AR', buyer, true);
  BEGIN
    PERFORM pg_temp.fulfill('SYNTHETIC_PAYMENT_LINK_AR', buyer);
    RAISE EXCEPTION 'Retry unexpectedly passed the account insert';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF issued.access_token IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.credit_transactions WHERE company_id = issued.company_id)
  THEN RAISE EXCEPTION 'Partial failure fixture did not match expected state'; END IF;
END $$;
ROLLBACK;
