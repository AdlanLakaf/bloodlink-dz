-- =====================================================================
-- BloodLink DZ · 04_security.sql
-- Least-privilege role for the API + row-level security on donors.
-- Run with:  psql "$DATABASE_URL" -v api_password='...' -f 04_security.sql
-- =====================================================================

-- The API never connects as postgres: superusers bypass row-level security.
CREATE ROLE bloodlink_api LOGIN PASSWORD :'api_password';

GRANT USAGE ON SCHEMA public TO bloodlink_api;
GRANT SELECT ON wilaya, hospital, compatibility TO bloodlink_api;
GRANT SELECT, INSERT, UPDATE, DELETE
   ON donor, staff, blood_bag, transfer_request TO bloodlink_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO bloodlink_api;
GRANT EXECUTE ON FUNCTION fn_find_suppliers(int) TO bloodlink_api;
GRANT EXECUTE ON PROCEDURE sp_fulfil_request(int, int) TO bloodlink_api;
-- No grant on person: a query through the parent would not apply donor's policy.

-- Each request sets app.hospital_id (from the caller's API key) inside its
-- transaction; a hospital then only sees and changes its own donors.
-- The coordinator key sets an empty value, so it sees no donor rows at all.
ALTER TABLE donor ENABLE ROW LEVEL SECURITY;
CREATE POLICY donor_own_hospital ON donor
  USING (hospital_id = nullif(current_setting('app.hospital_id', true), '')::int);
