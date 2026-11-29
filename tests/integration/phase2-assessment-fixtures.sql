-- Apply only inside the isolated local Postgres container.
BEGIN;
INSERT INTO public.assessments (
  id, slug, name_en, name_ar, type, status, price, num_questions,
  competency_ids, timer_minutes, allows_individual_access, allows_complimentary_access
)
SELECT id, slug, 'Synthetic ' || slug, 'تقييم اختباري', kind, 'active',
       CASE WHEN kind = 'scan' THEN 0 ELSE 100 END,
       CASE WHEN kind = 'scan' THEN 30 ELSE 75 END,
       ARRAY['synthetic_competency']::text[],
       CASE WHEN kind = 'scan' THEN 20 ELSE 90 END, individual, complimentary
FROM (VALUES
  ('outdoor_sales_mri', 'outdoor-mri', 'mri', false, true),
  ('sales_manager_mri', 'sales-manager-mri', 'mri', false, true),
  ('lawyer_client_conversion_mri', 'lawyer-client-conversion-mri', 'mri', false, true),
  ('sme_business_health_mri', 'sme-business-health-mri', 'mri', true, true),
  ('outdoor_sales_scan', 'outdoor-scan', 'scan', true, true),
  ('sales_manager_scan', 'sales-manager-scan', 'scan', false, false)
) AS fixture(id, slug, kind, individual, complimentary)
ON CONFLICT (id) DO NOTHING;
COMMIT;
