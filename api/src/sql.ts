// All SQL the API runs, in one place. Why: the SQL in the report and in the
// dashboard's "Show SQL" toggle must be exactly the SQL that runs.
// Only $n parameters, never string concatenation (no SQL injection).
// Q1–Q6 match db/07_queries.sql, where they are benchmarked.
// The dashboard keeps a verbatim copy (web/src/lib/sql.ts, `npm run sync-sql`)
// for its "Show SQL" toggles: it displays these texts, it never runs them.

/** Q1 · CREATE · record a donation. $1 donor id, $2 component.
 *  Trigger bag_before_insert sets the 8-week window and updates the donor;
 *  exclusion constraint one_donation_per_8_weeks refuses a donation too soon.
 *  Under RLS the SELECT only finds the caller's own donors. */
export const Q1_RECORD_DONATION = `
INSERT INTO blood_bag (blood_type, component, shelf_life, donor_id, hospital_id)
SELECT d.blood_type, $2::component,
       tstzrange(now(), now() + CASE $2::component WHEN 'red_cells' THEN interval '42 days'
                                                   WHEN 'plasma'    THEN interval '365 days'
                                                   ELSE interval '5 days' END),
       d.id, d.hospital_id
  FROM donor d
 WHERE d.id = $1
RETURNING id, blood_type, component, donor_id, hospital_id,
          lower(shelf_life) AS collected_at, upper(shelf_life) AS expires_at,
          upper(donation_window) AS next_donation_from`;

/** Q2 · READ · usable stock by blood group. $1 hospital id, or NULL for the
 *  whole country. GROUP BY + FILTER; range operator @> now() = not expired. */
export const Q2_STOCK = `
SELECT b.blood_type,
       count(*) FILTER (WHERE b.component = 'red_cells') AS red_cells,
       count(*) FILTER (WHERE b.component = 'plasma')    AS plasma,
       count(*) FILTER (WHERE b.component = 'platelets') AS platelets,
       count(*)                                          AS total,
       count(*) FILTER (WHERE upper(b.shelf_life) < now() + interval '7 days') AS expiring_7d,
       min(upper(b.shelf_life))                          AS next_expiry
  FROM blood_bag b
 WHERE ($1::int IS NULL OR b.hospital_id = $1)
   AND b.status = 'available'
   AND b.shelf_life @> now()
 GROUP BY b.blood_type
 ORDER BY b.blood_type`;

/** Q3 · UPDATE · fulfil a request from one supplier. $1 request, $2 supplier.
 *  The procedure locks bags with FOR UPDATE SKIP LOCKED: no bag given twice. */
export const Q3_FULFIL = `CALL sp_fulfil_request($1, $2)`;

/** Q3 follow-up: the bags the procedure just reserved. */
export const Q3_RESERVED_BAGS = `
SELECT id, blood_type, upper(shelf_life) AS expires_at
  FROM blood_bag
 WHERE transfer_request_id = $1
 ORDER BY upper(shelf_life)`;

/** Q4 · DELETE · erase a donor. ON DELETE SET NULL keeps their bags.
 *  RLS: another hospital's donor is invisible, so 0 rows -> 404. */
export const Q4_ERASE_DONOR = `DELETE FROM donor WHERE id = $1 RETURNING id`;

/** Q4 before the delete: how many bags stay in the stock history. */
export const Q4_BAGS_OF_DONOR = `SELECT count(*) AS bags FROM blood_bag WHERE donor_id = $1`;

/** Q5 · COMPLEX · rank hospitals able to supply a request. $1 request.
 *  fn_find_suppliers: CTEs, 4-table join, compatibility lookup, RANK().
 *  Joined back to hospital by its UNIQUE name to get the id the
 *  "Fulfil" button needs, without changing the function's signature. */
export const Q5_SUPPLIERS = `
SELECT h.id AS hospital_id, s.hospital, s.wilaya, s.bags, s.first_expiry, s.rank
  FROM fn_find_suppliers($1) s
  JOIN hospital h ON h.name = s.hospital
 ORDER BY s.rank`;

/** Q6 · ANALYTICS · days of supply per wilaya and blood group.
 *  usable red-cell bags / average units requested per day over 30 days. */
export const Q6_SHORTAGES = `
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
       coalesce(s.bags, 0)                                  AS bags,
       round(d.per_day, 2)                                  AS units_per_day,
       round(coalesce(s.bags, 0) / nullif(d.per_day, 0), 1) AS days_of_supply
  FROM demand d
  LEFT JOIN stock s USING (wilaya_code, blood_type)
  JOIN wilaya w ON w.code = d.wilaya_code
 ORDER BY days_of_supply, w.code, d.blood_type`;

// ---- Support reads (not part of Q1–Q6): the dashboard needs these lists ----

/** The request a supplier search or fulfilment is about. $1 request. */
export const REQUEST_BY_ID = `
SELECT r.id, r.blood_type, r.quantity, r.urgency, r.status, r.created_at,
       r.requesting_hospital_id, h.name AS requesting_hospital, w.name AS wilaya, w.region
  FROM transfer_request r
  JOIN hospital h ON h.id = r.requesting_hospital_id
  JOIN wilaya   w ON w.code = h.wilaya_code
 WHERE r.id = $1`;

/** Requests board. $1 status, $2 requesting facility or NULL for all.
 *  Emergencies first (enum order), then oldest. */
export const REQUESTS_LIST = `
SELECT r.id, r.blood_type, r.quantity, r.urgency, r.status, r.created_at,
       r.requesting_hospital_id, h.name AS requesting_hospital, w.name AS wilaya, w.region,
       s.name AS supplying_hospital
  FROM transfer_request r
  JOIN hospital h ON h.id = r.requesting_hospital_id
  JOIN wilaya   w ON w.code = h.wilaya_code
  LEFT JOIN hospital s ON s.id = r.supplying_hospital_id
 WHERE r.status = $1::request_status
   AND ($2::int IS NULL OR r.requesting_hospital_id = $2)
 ORDER BY r.urgency DESC, r.created_at
 LIMIT 200`;

/** Donors of the caller's hospital. No WHERE on hospital_id on purpose: the
 *  RLS policy donor_own_hospital filters the rows, so the same query returns
 *  different people per hospital key and nothing for the coordinator.
 *  Phone numbers are left out: the dashboard does not need them. */
export const DONORS_LIST = `
SELECT id, full_name, blood_type, sex, birth_date, last_donation_at,
       (last_donation_at IS NULL OR last_donation_at <= now() - interval '56 days') AS can_donate,
       count(*) OVER () AS total
  FROM donor
 ORDER BY id
 LIMIT $1`;

/** Facilities (hospitals and centres): public reference data, no personal data.
 *  (contact).phone reads one field of the composite type contact_info. */
export const HOSPITALS_LIST = `
SELECT h.id, h.name, h.type, w.code AS wilaya_code, w.name AS wilaya, w.region,
       (h.contact).phone AS phone, (h.contact).address AS address
  FROM hospital h
  JOIN wilaya w ON w.code = h.wilaya_code
 ORDER BY h.type = 'CTS', h.id`;

/** Wilaya picker for the facility form. */
export const WILAYAS_LIST = `SELECT code, name, region FROM wilaya ORDER BY code`;

// ---- Accounts, sessions and API keys (db/08_access.sql) ----

/** Login: the SECURITY DEFINER function compares the bcrypt hash, which the
 *  API role is not allowed to read. $1 e-mail, $2 password. */
export const LOGIN = `SELECT id, email, full_name, role, facility_id FROM fn_login($1, $2)`;

/** New session; only the SHA-256 of the cookie token is stored. Valid 12 h. */
export const SESSION_CREATE = `
INSERT INTO app_session (token_hash, user_id) VALUES ($1, $2)
RETURNING upper(valid) AS expires_at`;

/** Housekeeping at login: drop this user's expired sessions. */
export const SESSION_PURGE = `DELETE FROM app_session WHERE user_id = $1 AND NOT valid @> now()`;

export const SESSION_DELETE = `DELETE FROM app_session WHERE token_hash = $1`;

/** Who owns this session token? Range operator: valid @> now() = not expired. */
export const SESSION_USER = `
SELECT u.id, u.email, u.full_name, u.role, u.facility_id, h.name AS facility, h.type AS facility_type
  FROM app_session s
  JOIN app_user u ON u.id = s.user_id
  LEFT JOIN hospital h ON h.id = u.facility_id
 WHERE s.token_hash = $1 AND s.valid @> now() AND u.active`;

/** API key check: only ACTIVE keys come back; last use is recorded. */
export const KEY_AUTH = `SELECT * FROM fn_authenticate_key($1)`;

export const USERS_LIST = `
SELECT u.id, u.email, u.full_name, u.role, u.facility_id, h.name AS facility, u.active, u.created_at,
       (SELECT max(lower(s.valid)) FROM app_session s WHERE s.user_id = u.id) AS last_login
  FROM app_user u
  LEFT JOIN hospital h ON h.id = u.facility_id
 ORDER BY u.role, h.name NULLS FIRST, u.email`;

export const USER_BY_ID = `SELECT id, email, full_name, role, facility_id, active FROM app_user WHERE id = $1`;

/** New account. crypt(..., gen_salt('bf', 10)) = bcrypt with cost 10, in Postgres.
 *  A trigger refuses a role that does not match the facility type. */
export const USER_CREATE = `
INSERT INTO app_user (email, full_name, password_hash, role, facility_id)
VALUES (lower($1), $2, crypt($3, gen_salt('bf', 10)), $4::app_role, $5)
RETURNING id, email, full_name, role, facility_id, active`;

export const USER_UPDATE = `
UPDATE app_user SET email = lower($2), full_name = $3, role = $4::app_role, facility_id = $5, active = $6
 WHERE id = $1
RETURNING id, email, full_name, role, facility_id, active`;

/** Reset a password. A separate statement: the API may write the hash column,
 *  never read it, so it cannot be part of an UPDATE that reads the row. */
export const USER_SET_PASSWORD = `UPDATE app_user SET password_hash = crypt($2, gen_salt('bf', 10)) WHERE id = $1`;

/** Deactivated or deleted users are logged out at once. */
export const USER_END_SESSIONS = `DELETE FROM app_session WHERE user_id = $1`;

export const USER_DELETE = `DELETE FROM app_user WHERE id = $1 RETURNING id`;

/** API keys the caller may see: row-level security filters (all for a
 *  manager, own facility for staff). No WHERE clause on purpose. */
export const KEYS_LIST = `
SELECT k.id, k.name, k.key_prefix, k.scope, k.status, k.facility_id, h.name AS facility,
       ru.email AS requested_by, du.email AS decided_by,
       k.created_at, k.decided_at, k.last_used_at
  FROM api_key k
  LEFT JOIN hospital h  ON h.id = k.facility_id
  LEFT JOIN app_user ru ON ru.id = k.requested_by
  LEFT JOIN app_user du ON du.id = k.decided_by
 ORDER BY k.status = 'pending' DESC, k.created_at DESC`;

/** Request (staff: status pending) or create (manager: active) a key.
 *  RLS policy api_key_request refuses a non-manager inserting anything but
 *  a pending key for its own facility. */
export const KEY_CREATE = `
INSERT INTO api_key (name, key_hash, key_prefix, facility_id, scope, status, requested_by, decided_by, decided_at)
VALUES ($1, $2, $3, $4, $5::key_scope, $6::key_status, $7::int,
        CASE WHEN $6::key_status = 'active' THEN $7::int END,
        CASE WHEN $6::key_status = 'active' THEN now() END)
RETURNING id, name, key_prefix, facility_id, scope, status, created_at`;

/** Approve / reject / revoke. RLS policy api_key_decide lets staff set only
 *  'revoked', and only on their own keys; $3 = states it may move from. */
export const KEY_DECIDE = `
UPDATE api_key SET status = $2::key_status, decided_by = $4, decided_at = now()
 WHERE id = $1 AND status = ANY ($3::key_status[])
RETURNING id, name, status, decided_at`;

// ---- Data management (CRUD) for facility staff and managers ----

export const FACILITY_CREATE = `
INSERT INTO hospital (name, type, contact, wilaya_code)
VALUES ($1, $2, ROW($3, NULL, $4)::contact_info, $5)
RETURNING id, name, type, wilaya_code`;

export const FACILITY_UPDATE = `
UPDATE hospital SET name = $2, type = $3, contact = ROW($4, (contact).email, $5)::contact_info, wilaya_code = $6
 WHERE id = $1
RETURNING id, name, type, wilaya_code`;

/** Fails with a foreign-key error (-> 409) while donors, bags or staff remain. */
export const FACILITY_DELETE = `DELETE FROM hospital WHERE id = $1 RETURNING id`;

/** One donor of the caller's facility (RLS), for the edit form. */
export const DONOR_BY_ID = `
SELECT id, full_name, (contact).phone AS phone, blood_type, sex, birth_date, last_donation_at
  FROM donor WHERE id = $1`;

/** New donor. hospital_id comes from the session setting, and the RLS
 *  policy checks it again: staff can only register donors in their facility. */
export const DONOR_CREATE = `
INSERT INTO donor (full_name, contact, blood_type, sex, birth_date, hospital_id)
VALUES ($1, ROW($2, NULL, NULL)::contact_info, $3::blood_group, $4, $5,
        nullif(current_setting('app.hospital_id', true), '')::int)
RETURNING id, full_name, blood_type, sex, birth_date`;

/** Edit a donor. RLS: another facility's donor is invisible -> 0 rows -> 404. */
export const DONOR_UPDATE = `
UPDATE donor SET full_name = $2, contact = ROW($3, (contact).email, (contact).address)::contact_info,
                 blood_type = $4::blood_group, sex = $5, birth_date = $6
 WHERE id = $1
RETURNING id, full_name, blood_type, sex, birth_date`;

/** The facility's bags, soonest expiry first. $1 facility, $2 status or NULL, $3 limit. */
export const BAGS_LIST = `
SELECT b.id, b.blood_type, b.component, b.status,
       lower(b.shelf_life) AS collected_at, upper(b.shelf_life) AS expires_at,
       b.donor_id, b.transfer_request_id,
       count(*) OVER () AS total
  FROM blood_bag b
 WHERE b.hospital_id = $1
   AND ($2::bag_status IS NULL OR b.status = $2)
 ORDER BY upper(b.shelf_life)
 LIMIT $3`;

/** A bag leaves the stock: transfused ('used') or thrown away ('expired').
 *  Bags are never deleted: they are the traceability record. */
export const BAG_SET_STATUS = `
UPDATE blood_bag SET status = $3::bag_status
 WHERE id = $1 AND hospital_id = $2 AND status IN ('available', 'reserved')
RETURNING id, status`;

/** A hospital asks for blood. A trigger refuses centres (they only supply). */
export const REQUEST_CREATE = `
INSERT INTO transfer_request (requesting_hospital_id, blood_type, quantity, urgency, details)
VALUES ($1, $2::blood_group, $3, $4::urgency, $5::jsonb)
RETURNING id, blood_type, quantity, urgency, status, created_at`;

/** Cancel an open request: its own hospital, or a manager ($2 NULL). */
export const REQUEST_CANCEL = `
UPDATE transfer_request SET status = 'cancelled'
 WHERE id = $1 AND status = 'open' AND ($2::int IS NULL OR requesting_hospital_id = $2)
RETURNING id, status`;

/** Open requests the caller's facility can fill on its own. $1 facility.
 *  LATERAL subquery: compatible usable red cells this facility holds, per request. */
export const REQUESTS_FILLABLE = `
SELECT r.id, r.blood_type, r.quantity, r.urgency, r.created_at,
       h.name AS requesting_hospital, w.name AS wilaya, w.region, s.bags AS my_bags
  FROM transfer_request r
  JOIN hospital h ON h.id = r.requesting_hospital_id
  JOIN wilaya   w ON w.code = h.wilaya_code
 CROSS JOIN LATERAL (
       SELECT count(*) AS bags
         FROM blood_bag b
         JOIN compatibility c ON c.donor_type = b.blood_type AND c.recipient_type = r.blood_type
        WHERE b.hospital_id = $1 AND b.status = 'available' AND b.component = 'red_cells'
          AND b.shelf_life @> now()) s
 WHERE r.status = 'open' AND r.requesting_hospital_id <> $1 AND s.bags >= r.quantity
 ORDER BY r.urgency DESC, r.created_at
 LIMIT 100`;

// ---- Analytics for the dashboard charts. $1 = a facility id, or NULL for
// the whole country. generate_series builds the calendar, so days with no
// activity are real zeros instead of missing bars. ----

/** Bags requested per day over the last 30 days, split by urgency (FILTER). */
export const A_REQUESTS_DAILY = `
WITH days AS (
  SELECT d::date AS day FROM generate_series(current_date - 29, current_date, interval '1 day') d
), opened AS (
  SELECT created_at::date AS day,
         sum(quantity) FILTER (WHERE urgency = 'normal')    AS normal,
         sum(quantity) FILTER (WHERE urgency = 'urgent')    AS urgent,
         sum(quantity) FILTER (WHERE urgency = 'emergency') AS emergency,
         count(*)                                           AS requests
    FROM transfer_request
   WHERE created_at >= current_date - 29
     AND ($1::int IS NULL OR requesting_hospital_id = $1)
   GROUP BY 1
), closed AS (
  SELECT fulfilled_at::date AS day, count(*) AS fulfilled
    FROM transfer_request
   WHERE fulfilled_at >= current_date - 29
     AND ($1::int IS NULL OR requesting_hospital_id = $1 OR supplying_hospital_id = $1)
   GROUP BY 1
)
SELECT days.day,
       coalesce(o.normal, 0) AS normal, coalesce(o.urgent, 0) AS urgent, coalesce(o.emergency, 0) AS emergency,
       coalesce(o.requests, 0) AS requests, coalesce(c.fulfilled, 0) AS fulfilled
  FROM days
  LEFT JOIN opened o USING (day)
  LEFT JOIN closed c USING (day)
 ORDER BY days.day`;

/** Usable bags that reach the end of their shelf life on each of the next 14 days. */
export const A_EXPIRING_DAILY = `
SELECT d::date AS day,
       count(b.id) FILTER (WHERE b.component = 'red_cells') AS red_cells,
       count(b.id) FILTER (WHERE b.component <> 'red_cells') AS other
  FROM generate_series(current_date, current_date + 13, interval '1 day') d
  LEFT JOIN blood_bag b
         ON upper(b.shelf_life) >= d AND upper(b.shelf_life) < d + interval '1 day'
        AND b.status = 'available' AND b.shelf_life @> now()
        AND ($1::int IS NULL OR b.hospital_id = $1)
 GROUP BY d
 ORDER BY d`;

/** Bags collected per week over the last 12 weeks (date_trunc on the range's lower bound). */
export const A_COLLECTED_WEEKLY = `
SELECT w::date AS week, count(b.id) AS bags
  FROM generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week') w
  LEFT JOIN blood_bag b
         ON lower(b.shelf_life) >= w AND lower(b.shelf_life) < w + interval '1 week'
        AND ($1::int IS NULL OR b.hospital_id = $1)
 GROUP BY w
 ORDER BY w`;

/** Days of supply per region: usable red cells / average bags requested per day (30 days). */
export const A_REGIONS = `
WITH stock AS (
  SELECT w.region, count(*) AS red_cells
    FROM blood_bag b JOIN hospital h ON h.id = b.hospital_id JOIN wilaya w ON w.code = h.wilaya_code
   WHERE b.status = 'available' AND b.component = 'red_cells' AND b.shelf_life @> now()
   GROUP BY w.region
), demand AS (
  SELECT w.region, sum(r.quantity) / 30.0 AS per_day
    FROM transfer_request r JOIN hospital h ON h.id = r.requesting_hospital_id JOIN wilaya w ON w.code = h.wilaya_code
   WHERE r.created_at >= now() - interval '30 days' AND r.status <> 'cancelled'
   GROUP BY w.region
)
SELECT s.region, s.red_cells, round(coalesce(d.per_day, 0), 2) AS per_day,
       round(s.red_cells / nullif(d.per_day, 0), 1) AS days_of_supply
  FROM stock s LEFT JOIN demand d USING (region)
 ORDER BY days_of_supply NULLS LAST`;

/** Usable red cells per facility, largest first (RANK over the whole country). */
export const A_FACILITIES = `
SELECT h.id, h.name, h.type, count(b.id) AS red_cells,
       rank() OVER (ORDER BY count(b.id) DESC) AS rank
  FROM hospital h
  LEFT JOIN blood_bag b ON b.hospital_id = h.id AND b.status = 'available'
                       AND b.component = 'red_cells' AND b.shelf_life @> now()
 GROUP BY h.id
 ORDER BY red_cells DESC`;

// System health probe (GET /system/health): server version, database size,
// and how many connections the database holds (all clients, not only ours).
export const SYSTEM_DB = `
SELECT current_setting('server_version')               AS version,
       pg_size_pretty(pg_database_size(current_database())) AS size,
       (SELECT count(*)::int FROM pg_stat_activity
         WHERE datname = current_database())            AS connections,
       current_user                                     AS connected_as`;
