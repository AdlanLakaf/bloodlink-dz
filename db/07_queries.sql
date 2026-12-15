-- =====================================================================
-- BloodLink DZ · 07_queries.sql
-- The six operations Q1–Q6, each one an API endpoint, each wrapped in
-- EXPLAIN (ANALYZE) so its real execution time can be measured.
--
-- Run it twice: once after 05_seed.sql (no secondary indexes) and once
-- after 06_indexes.sql, then compare the "Execution Time" lines.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/07_queries.sql
--
-- Run as the owner (postgres): the benchmark must see every row. The
-- last section switches to bloodlink_api to show row-level security.
-- Writes (Q1, Q3, Q4) run inside BEGIN … ROLLBACK, so the script can be
-- run again and again on the same data. Why: EXPLAIN ANALYZE really
-- executes the statement.
-- =====================================================================
\pset pager off
SET max_parallel_workers_per_gather = 0;   -- why: same plans on a laptop and on Railway

-- Parameters, picked from the seeded data so the script needs no editing.
-- A hospital, a donor of that hospital who may give again (> 56 days),
-- an open request and its best supplier.
\set hospital 1
SELECT id AS donor_ok
  FROM donor
 WHERE hospital_id = :hospital
   AND (last_donation_at IS NULL OR last_donation_at < now() - interval '60 days')
 ORDER BY id LIMIT 1 \gset
SELECT id AS donor_recent
  FROM donor
 WHERE hospital_id = :hospital AND last_donation_at > now() - interval '30 days'
 ORDER BY id LIMIT 1 \gset
SELECT r.id AS request
  FROM transfer_request r
 WHERE r.status = 'open'
   AND EXISTS (SELECT 1 FROM fn_find_suppliers(r.id))
 ORDER BY r.id LIMIT 1 \gset
SELECT h.id AS supplier
  FROM fn_find_suppliers(:request) s JOIN hospital h ON h.name = s.hospital
 ORDER BY s.rank LIMIT 1 \gset
\echo 'Parameters: hospital' :hospital ', donor' :donor_ok ', request' :request ', supplier' :supplier

-- ---------------------------------------------------------------------
-- Q1 · CREATE · Record a donation                     POST /donations
-- One INSERT. The BEFORE INSERT trigger sets donation_window and updates
-- donor.last_donation_at; the exclusion constraint one_donation_per_8_weeks
-- refuses the row if this donor gave less than 56 days ago.
-- Group and hospital are copied from the donor, so the client cannot send
-- a wrong group; under RLS the SELECT only finds the caller's own donors.
-- API parameters: $1 donor id, $2 component.
-- ---------------------------------------------------------------------
\echo '=== Q1 record a donation'
BEGIN;
EXPLAIN (ANALYZE, COSTS OFF)
INSERT INTO blood_bag (blood_type, component, shelf_life, donor_id, hospital_id)
SELECT d.blood_type, 'red_cells'::component,                          -- $2
       tstzrange(now(), now() + CASE 'red_cells'::component WHEN 'red_cells' THEN interval '42 days'
                                                            WHEN 'plasma'    THEN interval '365 days'
                                                            ELSE interval '5 days' END),
       d.id, d.hospital_id
  FROM donor d
 WHERE d.id = :donor_ok                                                 -- $1
RETURNING id, blood_type, component, donor_id, hospital_id,
          lower(shelf_life) AS collected_at, upper(shelf_life) AS expires_at,
          upper(donation_window) AS next_donation_from;
ROLLBACK;

-- ---------------------------------------------------------------------
-- Q2 · READ · Usable stock of one hospital by blood group    GET /stock
-- GROUP BY with FILTER: one pass gives one column per component.
-- shelf_life @> now() is the range operator for "not expired yet".
-- Index used after 06: bag_stock_idx (hospital_id, status, blood_type).
-- API parameter: $1 hospital id, or NULL for the national total (the
-- planner folds "$1 IS NULL OR …" away once it knows the value).
-- ---------------------------------------------------------------------
\echo '=== Q2 stock by blood group'
EXPLAIN (ANALYZE, COSTS OFF)
SELECT b.blood_type,
       count(*) FILTER (WHERE b.component = 'red_cells') AS red_cells,
       count(*) FILTER (WHERE b.component = 'plasma')    AS plasma,
       count(*) FILTER (WHERE b.component = 'platelets') AS platelets,
       count(*)                                          AS total,
       count(*) FILTER (WHERE upper(b.shelf_life) < now() + interval '7 days') AS expiring_7d,
       min(upper(b.shelf_life))                          AS next_expiry
  FROM blood_bag b
 WHERE (:hospital::int IS NULL OR b.hospital_id = :hospital) -- $1
   AND b.status = 'available'
   AND b.shelf_life @> now()
 GROUP BY b.blood_type
 ORDER BY b.blood_type;

-- ---------------------------------------------------------------------
-- Q3 · UPDATE · Fulfil a request              POST /requests/{id}/fulfil
-- The API calls the procedure:  CALL sp_fulfil_request($1, $2)
-- EXPLAIN cannot wrap a CALL, so we time the CALL with \timing and also
-- EXPLAIN the bag-picking statement that runs inside it
-- (SELECT … FOR UPDATE SKIP LOCKED: no bag can be given twice).
-- ---------------------------------------------------------------------
\echo '=== Q3 fulfil a request (bag-picking step)'
BEGIN;
EXPLAIN (ANALYZE, COSTS OFF)
SELECT b.id
  FROM blood_bag b
  JOIN compatibility c ON c.donor_type = b.blood_type
  JOIN transfer_request r ON c.recipient_type = r.blood_type
 WHERE r.id = :request
   AND b.hospital_id = :supplier
   AND b.status = 'available' AND b.component = 'red_cells'
   AND b.shelf_life @> now()
 ORDER BY upper(b.shelf_life)
 LIMIT (SELECT quantity FROM transfer_request WHERE id = :request)
   FOR UPDATE OF b SKIP LOCKED;
ROLLBACK;

\echo '=== Q3 fulfil a request (whole procedure, timed on the server)'
-- Why clock_timestamp() and not psql's \timing: \timing is measured on the
-- laptop and would mostly show the network round trip to Railway.
SELECT set_config('test.request', :'request', false),
       set_config('test.supplier', :'supplier', false);
BEGIN;
DO $$
DECLARE t0 timestamptz := clock_timestamp();
BEGIN
  CALL sp_fulfil_request(current_setting('test.request')::int,
                         current_setting('test.supplier')::int);
  RAISE NOTICE 'Procedure Time: % ms',
    round(extract(epoch FROM clock_timestamp() - t0)::numeric * 1000, 3);
END $$;
SELECT id, status, supplying_hospital_id, fulfilled_at FROM transfer_request WHERE id = :request;
ROLLBACK;

-- ---------------------------------------------------------------------
-- Q4 · DELETE · Erase a donor (right to erasure, Law 18-07)
--                                                     DELETE /donors/{id}
-- ON DELETE SET NULL keeps the donor's bags in the stock history.
-- Under RLS a hospital can only delete its own donors: another hospital's
-- donor is invisible, so the DELETE hits 0 rows and the API returns 404.
-- The SET NULL lookup on blood_bag.donor_id is served by the exclusion
-- constraint's GiST index (donor_id, donation_window).
-- API parameter: $1 donor id.
-- ---------------------------------------------------------------------
\echo '=== Q4 erase a donor'
BEGIN;
EXPLAIN (ANALYZE, COSTS OFF)
DELETE FROM donor WHERE id = :donor_ok                      -- $1
RETURNING id;
SELECT count(*) AS bags_kept_without_donor
  FROM blood_bag WHERE donor_id IS NULL;
ROLLBACK;

-- ---------------------------------------------------------------------
-- Q5 · COMPLEX · Rank the hospitals able to supply a request
--                                             GET /requests/{id}/suppliers
-- fn_find_suppliers (03_functions.sql): 2 CTEs, a 4-table join
-- (transfer_request, hospital, wilaya, blood_bag + compatibility),
-- range operator, GROUP BY and the RANK() window function.
-- It is a single-statement STABLE SQL function, so the planner inlines it
-- and EXPLAIN shows the real plan, not just "Function Scan".
-- ---------------------------------------------------------------------
\echo '=== Q5 rank possible suppliers'
EXPLAIN (ANALYZE, COSTS OFF)
SELECT * FROM fn_find_suppliers(:request);                  -- $1
SELECT * FROM fn_find_suppliers(:request);

-- ---------------------------------------------------------------------
-- Q6 · ANALYTICS · Days of supply per wilaya and blood group
--                                                          GET /shortages
-- days of supply = usable red-cell bags / average units requested per day
-- over the last 30 days. Requests are used as the demand signal because
-- they are the only dated record of need in the schema.
-- NULLIF avoids a division by zero when a wilaya had no demand.
-- Index used after 06: request_recent_idx and the partial GiST index.
-- ---------------------------------------------------------------------
\echo '=== Q6 days of supply per wilaya'
EXPLAIN (ANALYZE, COSTS OFF)
WITH stock AS (
  SELECT h.wilaya_code, b.blood_type, count(*) AS bags
    FROM blood_bag b
    JOIN hospital h ON h.id = b.hospital_id
   WHERE b.status = 'available' AND b.component = 'red_cells'
     AND b.shelf_life @> now()
   GROUP BY h.wilaya_code, b.blood_type
), demand AS (
  SELECT h.wilaya_code, r.blood_type, sum(r.quantity) / 30.0 AS per_day
    FROM transfer_request r
    JOIN hospital h ON h.id = r.requesting_hospital_id
   WHERE r.created_at >= now() - interval '30 days'
     AND r.status <> 'cancelled'
   GROUP BY h.wilaya_code, r.blood_type
)
SELECT w.code, w.name AS wilaya, w.region, d.blood_type,
       coalesce(s.bags, 0)                                AS bags,
       round(d.per_day, 2)                                AS units_per_day,
       round(coalesce(s.bags, 0) / nullif(d.per_day, 0), 1) AS days_of_supply
  FROM demand d
  LEFT JOIN stock s USING (wilaya_code, blood_type)
  JOIN wilaya w ON w.code = d.wilaya_code
 ORDER BY days_of_supply, w.code, d.blood_type;

-- =====================================================================
-- Constraint and security tests (outputs go in report section 2.6)
-- =====================================================================

\echo '=== Test 1: a second donation within 8 weeks is refused'
-- psql variables are not expanded inside $$ … $$, so pass the id as a setting.
SELECT set_config('test.donor', :'donor_recent', false);
DO $$
BEGIN
  INSERT INTO blood_bag (blood_type, shelf_life, donor_id, hospital_id)
  SELECT blood_type, tstzrange(now(), now() + interval '42 days'), id, hospital_id
    FROM donor WHERE id = current_setting('test.donor')::int;
  RAISE EXCEPTION 'test failed: the donation was accepted';
EXCEPTION WHEN exclusion_violation THEN
  RAISE NOTICE 'refused as expected: %', SQLERRM;
END $$;

\echo '=== Test 2: row-level security as bloodlink_api'
BEGIN;
SET LOCAL ROLE bloodlink_api;
SELECT set_config('app.hospital_id', '3', true);
SELECT count(*) AS donors_seen_by_hospital_3 FROM donor;
DELETE FROM donor WHERE hospital_id <> 3;                   -- other hospitals' donors are invisible: DELETE 0
SELECT set_config('app.hospital_id', '', true);
SELECT count(*) AS donors_seen_by_coordinator FROM donor;
ROLLBACK;
