-- =====================================================================
-- BloodLink DZ · 01_types.sql
-- User-defined types (object-relational feature #1).
-- Why: valid values are defined ONCE and reused by every table, so a
-- wrong value (e.g. blood group 'C+') can never be stored anywhere.
-- =====================================================================

-- btree_gist lets a GiST index mix "=" on plain columns (donor_id) with
-- "&&" on ranges; needed by the exclusion constraint in 02_schema.sql.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TYPE blood_group    AS ENUM ('O-','O+','A-','A+','B-','B+','AB-','AB+');
CREATE TYPE component      AS ENUM ('red_cells','plasma','platelets');
CREATE TYPE bag_status     AS ENUM ('available','reserved','used','expired');
CREATE TYPE urgency        AS ENUM ('normal','urgent','emergency');
CREATE TYPE request_status AS ENUM ('open','fulfilled','cancelled');
CREATE TYPE staff_role     AS ENUM ('nurse','doctor','lab_technician','manager');

-- Composite type: one structured value with the same shape everywhere.
-- Read a field with (contact).phone
CREATE TYPE contact_info AS (phone text, email text, address text);
