-- =====================================================================
-- BloodLink DZ · 08_access.sql
-- Accounts, roles (RBAC), sessions, API keys with approval, and blood
-- transfusion centres. Runs after 01–06 on a database that already has data.
--
-- Scope change (15 Dec 2026, decided by the team): the first version had one
-- static key per hospital and no accounts. The dashboard now needs logins
-- for three roles and a way to hand out keys to hospital software.
--
-- Database features shown here:
--   * pgcrypto crypt()/gen_salt('bf'): bcrypt password hashes made by Postgres
--   * column-level privileges: the API role can WRITE a password hash but can
--     never READ one back; only the SECURITY DEFINER login function compares
--   * row-level security with separate SELECT / INSERT / UPDATE policies:
--     a hospital cannot approve its own API key, even if the API had a bug
--   * range type tstzrange for session validity (valid @> now())
--   * triggers that keep cross-table rules (role ↔ facility type, centres
--     do not request blood)
-- =====================================================================
SET client_encoding = 'UTF8';

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- crypt(), gen_salt('bf'): bcrypt in the database

-- ---------------------------------------------------------------------
-- 1. Blood transfusion centres (CTS) are facilities like hospitals.
-- Why the same table: they hold bags and supply requests exactly like a
-- hospital, so stock, Q2, Q5 (fn_find_suppliers) and Q3 work unchanged.
-- What differs (they have no patients, so they never request blood) is a
-- trigger below, not a second copy of every query.
-- ---------------------------------------------------------------------
ALTER TABLE hospital DROP CONSTRAINT hospital_type_check;
ALTER TABLE hospital ADD CONSTRAINT hospital_type_check CHECK (type IN ('CHU', 'EPH', 'CTS'));
COMMENT ON TABLE hospital IS 'Facilities: hospitals (CHU, EPH) and blood transfusion centres (CTS).';

CREATE FUNCTION trg_request_not_from_centre() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT type FROM hospital WHERE id = NEW.requesting_hospital_id) = 'CTS' THEN
    RAISE EXCEPTION 'a transfusion centre supplies blood; it cannot request it';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER request_not_from_centre
BEFORE INSERT OR UPDATE OF requesting_hospital_id ON transfer_request
FOR EACH ROW EXECUTE FUNCTION trg_request_not_from_centre();

-- ---------------------------------------------------------------------
-- 2. Accounts and roles.
-- manager  = national system manager (no facility)
-- hospital = staff of a CHU / EPH
-- centre   = staff of a transfusion centre (the "supplier" role)
-- ---------------------------------------------------------------------
CREATE TYPE app_role AS ENUM ('manager', 'hospital', 'centre');

CREATE TABLE app_user (
  id            int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+$'),
  full_name     text NOT NULL,
  password_hash text NOT NULL,                 -- bcrypt from crypt(); never the password
  role          app_role NOT NULL,
  facility_id   int REFERENCES hospital(id),   -- RESTRICT: a facility with staff cannot vanish
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'manager') = (facility_id IS NULL))   -- managers are national, staff belong somewhere
);
-- Case-insensitive uniqueness without the citext extension.
CREATE UNIQUE INDEX app_user_email_key ON app_user (lower(email));

-- The role must match the facility type (hospital staff in a CHU/EPH, centre
-- staff in a CTS). A CHECK cannot read another table, so a trigger does it.
CREATE FUNCTION trg_user_role_matches_facility() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE t text;
BEGIN
  IF NEW.role = 'manager' THEN RETURN NEW; END IF;
  SELECT type INTO t FROM hospital WHERE id = NEW.facility_id;
  IF (NEW.role = 'centre') <> (t = 'CTS') THEN
    RAISE EXCEPTION 'role % does not match facility type %', NEW.role, t;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER user_role_matches_facility
BEFORE INSERT OR UPDATE OF role, facility_id ON app_user
FOR EACH ROW EXECUTE FUNCTION trg_user_role_matches_facility();

-- ---------------------------------------------------------------------
-- 3. Sessions. The browser cookie holds a random token; only its SHA-256 is
-- stored, so a stolen database dump does not log anyone in.
-- ---------------------------------------------------------------------
CREATE TABLE app_session (
  token_hash text PRIMARY KEY,
  user_id    int NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  valid      tstzrange NOT NULL DEFAULT tstzrange(now(), now() + interval '12 hours')
);
CREATE INDEX app_session_user_idx ON app_session (user_id);

-- ---------------------------------------------------------------------
-- 4. API keys for hospital software and server-to-server use.
-- Staff REQUEST a key (pending); a manager APPROVES it before it works.
-- facility_id NULL = a national key (acts as a manager, e.g. a ministry system).
-- ---------------------------------------------------------------------
CREATE TYPE key_status AS ENUM ('pending', 'active', 'rejected', 'revoked');
CREATE TYPE key_scope  AS ENUM ('read', 'write');

CREATE TABLE api_key (
  id           int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         text NOT NULL,                  -- what uses it, e.g. "Lab system"
  key_hash     text NOT NULL UNIQUE,           -- SHA-256 hex; the key itself is shown once, never stored
  key_prefix   text NOT NULL,                  -- first characters, to recognise a key in a list
  facility_id  int REFERENCES hospital(id) ON DELETE CASCADE,
  scope        key_scope  NOT NULL DEFAULT 'read',
  status       key_status NOT NULL DEFAULT 'pending',
  requested_by int REFERENCES app_user(id) ON DELETE SET NULL,
  decided_by   int REFERENCES app_user(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz,
  last_used_at timestamptz,
  CHECK ((status = 'pending') = (decided_at IS NULL))
);

-- The old per-hospital demo keys (bl_demo_n) become ordinary approved keys,
-- so there is one way to authenticate a key, and the column goes away.
INSERT INTO api_key (name, key_hash, key_prefix, facility_id, scope, status, decided_at)
SELECT 'Demo key', api_key_hash, 'bl_demo_' || id, id, 'write', 'active', now()
  FROM hospital
 WHERE api_key_hash IS NOT NULL;
ALTER TABLE hospital DROP COLUMN api_key_hash;

-- ---------------------------------------------------------------------
-- 5. Security functions. SECURITY DEFINER: they run with the owner's rights,
-- so the API role can ask "is this password right?" without being able to
-- read any password hash itself. search_path is pinned (standard hardening
-- for definer functions).
-- ---------------------------------------------------------------------
CREATE FUNCTION fn_login(p_email text, p_password text)
RETURNS TABLE (id int, email text, full_name text, role app_role, facility_id int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id, u.email, u.full_name, u.role, u.facility_id
    FROM app_user u
   WHERE lower(u.email) = lower(p_email)
     AND u.active
     AND u.password_hash = crypt(p_password, u.password_hash);   -- bcrypt compare
$$;

-- Finds an ACTIVE key by its hash (RLS would hide it: nobody is known yet)
-- and records when it was last used.
CREATE FUNCTION fn_authenticate_key(p_hash text)
RETURNS TABLE (key_id int, key_name text, scope key_scope, facility_id int, facility text, facility_type text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH k AS (                                   -- data-modifying CTE: update, then join
    UPDATE api_key SET last_used_at = now()
     WHERE key_hash = p_hash AND status = 'active'
    RETURNING id, name, scope, facility_id
  )
  SELECT k.id, k.name, k.scope, k.facility_id, h.name, h.type
    FROM k LEFT JOIN hospital h ON h.id = k.facility_id;
$$;

-- ---------------------------------------------------------------------
-- 6. Privileges for the API role.
-- ---------------------------------------------------------------------
-- Facilities: managers create, edit and delete them (role checked in the API;
-- deleting one with donors or bags fails on its foreign keys -> 409).
GRANT INSERT, UPDATE, DELETE ON hospital TO bloodlink_api;

-- Column privileges: every column of app_user is readable EXCEPT password_hash.
-- The API can set a hash (INSERT/UPDATE) but never read one back.
GRANT SELECT (id, email, full_name, role, facility_id, active, created_at) ON app_user TO bloodlink_api;
GRANT INSERT (email, full_name, password_hash, role, facility_id, active) ON app_user TO bloodlink_api;
GRANT UPDATE (email, full_name, password_hash, role, facility_id, active) ON app_user TO bloodlink_api;
GRANT DELETE ON app_user TO bloodlink_api;

GRANT SELECT, INSERT, DELETE ON app_session TO bloodlink_api;
GRANT SELECT, INSERT, UPDATE ON api_key TO bloodlink_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO bloodlink_api;

REVOKE ALL ON FUNCTION fn_login(text, text), fn_authenticate_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_login(text, text), fn_authenticate_key(text) TO bloodlink_api;

-- ---------------------------------------------------------------------
-- 7. Row-level security on API keys. Each request sets app.role and
-- app.hospital_id (see the API). One policy per command, so reading,
-- requesting and changing a key follow different rules:
--   read:    a manager sees every key, staff see their facility's keys
--   insert:  staff may only create PENDING keys for their own facility
--   update:  staff may only REVOKE their own keys; approving is manager-only
-- ---------------------------------------------------------------------
ALTER TABLE api_key ENABLE ROW LEVEL SECURITY;

CREATE POLICY api_key_read ON api_key FOR SELECT
  USING (current_setting('app.role', true) = 'manager'
         OR facility_id = nullif(current_setting('app.hospital_id', true), '')::int);

CREATE POLICY api_key_request ON api_key FOR INSERT
  WITH CHECK (current_setting('app.role', true) = 'manager'
              OR (facility_id = nullif(current_setting('app.hospital_id', true), '')::int
                  AND status = 'pending'));

CREATE POLICY api_key_decide ON api_key FOR UPDATE
  USING (current_setting('app.role', true) = 'manager'
         OR facility_id = nullif(current_setting('app.hospital_id', true), '')::int)
  WITH CHECK (current_setting('app.role', true) = 'manager'
              OR (facility_id = nullif(current_setting('app.hospital_id', true), '')::int
                  AND status = 'revoked'));

-- ---------------------------------------------------------------------
-- 8. Demo data (synthetic). Demo password for every account below:
--    BloodLink-demo-2026   (change before any real use, like the demo keys)
-- ---------------------------------------------------------------------
-- Five transfusion centres, one per large region capital.
INSERT INTO hospital (name, type, contact, wilaya_code)
SELECT c.name, 'CTS', ROW('+213 ' || c.phone, NULL, 'Centre de transfusion, ' || w.name)::contact_info, c.code
  FROM (VALUES ('CNTS Alger', 16, '21 00 16 16'), ('CTS Oran', 31, '41 00 31 31'),
               ('CTS Constantine', 25, '31 00 25 25'), ('CTS Ouargla', 30, '29 00 30 30'),
               ('CTS Annaba', 23, '38 00 23 23')) AS c(name, code, phone)
  JOIN wilaya w ON w.code = c.code;

-- Their donors (no recent donation, so the donation form works at once).
INSERT INTO donor (full_name, contact, blood_type, sex, birth_date, hospital_id)
SELECT f.first || ' ' || l.last, NULL,
       (ARRAY['O+','O+','O+','A+','A+','B+','O-','A-','B-','AB+','AB-'])[1 + (g * 7 + h.id) % 11]::blood_group,
       CASE WHEN g % 2 = 0 THEN 'M' ELSE 'F' END,
       date '1970-01-01' + (g * 97 % 12000),
       h.id
  FROM hospital h
  CROSS JOIN generate_series(1, 60) g
  CROSS JOIN LATERAL (SELECT (ARRAY['Amine','Sofiane','Yacine','Karim','Nassim','Lina','Amel','Sara','Imane','Rania'])[1 + g % 10] AS first) f
  CROSS JOIN LATERAL (SELECT (ARRAY['Haddad','Mebarki','Benali','Kaci','Zerrouki','Saidi','Bouzid','Cherif'])[1 + (g / 10) % 8] AS last) l
 WHERE h.type = 'CTS';

-- Their stock: 240 bags each, collected over the last 40 days, no donor link
-- (collected before this system, like the bags of a donor who was erased).
INSERT INTO blood_bag (blood_type, component, shelf_life, hospital_id)
SELECT (ARRAY['O+','O+','O+','A+','A+','A+','B+','O-','A-','B-','AB+','AB-'])[1 + (g * 5 + h.id) % 12]::blood_group,
       c.component,
       tstzrange(now() - (g % 40) * interval '1 day',
                 now() - (g % 40) * interval '1 day'
                 + CASE c.component WHEN 'red_cells' THEN interval '42 days'
                                    WHEN 'plasma'    THEN interval '365 days'
                                    ELSE interval '5 days' END),
       h.id
  FROM hospital h
  CROSS JOIN generate_series(1, 240) g
  CROSS JOIN LATERAL (SELECT (CASE WHEN g % 6 = 0 THEN 'plasma' ELSE 'red_cells' END)::component AS component) c
 WHERE h.type = 'CTS';

-- One manager, one account per facility (hospital<id>@ / centre<id>@).
INSERT INTO app_user (email, full_name, password_hash, role, facility_id)
VALUES ('manager@bloodlink.dz', 'National coordinator', crypt('BloodLink-demo-2026', gen_salt('bf', 10)), 'manager', NULL);

INSERT INTO app_user (email, full_name, password_hash, role, facility_id)
SELECT CASE WHEN h.type = 'CTS' THEN 'centre' ELSE 'hospital' END || h.id || '@bloodlink.dz',
       'Staff, ' || h.name,
       crypt('BloodLink-demo-2026', gen_salt('bf', 10)),
       (CASE WHEN h.type = 'CTS' THEN 'centre' ELSE 'hospital' END)::app_role,
       h.id
  FROM hospital h;

-- One pending key request, so the approval queue has something to show.
-- Its hash comes from random bytes: nobody knows the key, so approving it in
-- a demo creates no usable credential.
INSERT INTO api_key (name, key_hash, key_prefix, facility_id, scope, requested_by)
SELECT 'Laboratory system', encode(sha256(gen_random_bytes(32)), 'hex'),
       'bl_live_demo', 3, 'write', u.id
  FROM app_user u WHERE u.email = 'hospital3@bloodlink.dz';

ANALYZE hospital, donor, blood_bag, app_user, api_key;
