-- =====================================================================
-- BloodLink DZ · 02_schema.sql
-- Tables, inheritance, range types and the exclusion constraint.
-- Secondary indexes are in 06_indexes.sql so they can be benchmarked.
-- =====================================================================

-- Reference data -------------------------------------------------------
CREATE TABLE wilaya (
  code   smallint PRIMARY KEY,
  name   text NOT NULL UNIQUE,
  region text NOT NULL CHECK (region IN ('Centre','Est','Ouest','Sud'))
);

CREATE TABLE hospital (
  id           int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         text NOT NULL UNIQUE,
  type         text NOT NULL CHECK (type IN ('CHU','EPH')),
  contact      contact_info,                 -- composite type
  api_key_hash text UNIQUE,                  -- SHA-256 of the hospital's API key, never the key itself
  wilaya_code  smallint NOT NULL REFERENCES wilaya(code)
);

-- Which donor groups a recipient group can receive (red cells, ABO/Rh).
CREATE TABLE compatibility (
  recipient_type blood_group,
  donor_type     blood_group,
  PRIMARY KEY (recipient_type, donor_type)
);

-- Inheritance (object-relational feature #2) -----------------------------
-- person holds what donors and staff share. Ids come from ONE sequence so
-- they stay unique across children (defaults are inherited, keys are not).
CREATE SEQUENCE person_id_seq;
CREATE TABLE person (
  id         int  NOT NULL DEFAULT nextval('person_id_seq'),
  full_name  text NOT NULL,
  contact    contact_info,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE donor (
  blood_type       blood_group NOT NULL,
  sex              char(1) NOT NULL CHECK (sex IN ('M','F')),
  birth_date       date NOT NULL,
  last_donation_at timestamptz,
  hospital_id      int NOT NULL REFERENCES hospital(id),
  PRIMARY KEY (id)                 -- keys are NOT inherited: declared on the child
) INHERITS (person);

CREATE TABLE staff (
  job         staff_role NOT NULL,
  hospital_id int NOT NULL REFERENCES hospital(id),
  PRIMARY KEY (id)
) INHERITS (person);

-- Requests between hospitals -------------------------------------------
CREATE TABLE transfer_request (
  id                     int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requesting_hospital_id int NOT NULL REFERENCES hospital(id),
  supplying_hospital_id  int REFERENCES hospital(id),
  blood_type             blood_group NOT NULL,
  quantity               int NOT NULL CHECK (quantity > 0),
  urgency                urgency NOT NULL DEFAULT 'normal',
  status                 request_status NOT NULL DEFAULT 'open',
  details                jsonb NOT NULL DEFAULT '{}',   -- free fields sent by hospital software
  created_at             timestamptz NOT NULL DEFAULT now(),
  fulfilled_at           timestamptz,
  CHECK (supplying_hospital_id IS DISTINCT FROM requesting_hospital_id)
);

-- Blood bags: range type + exclusion constraint (features #3 and #4) -----
CREATE TABLE blood_bag (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  blood_type          blood_group NOT NULL,
  component           component   NOT NULL DEFAULT 'red_cells',
  status              bag_status  NOT NULL DEFAULT 'available',
  shelf_life          tstzrange   NOT NULL,   -- [collected, expires)
  donation_window     tstzrange,              -- [collected, collected + 56 days), set by trigger
  donor_id            int REFERENCES donor(id) ON DELETE SET NULL,   -- erasing a donor keeps the stock history
  hospital_id         int NOT NULL REFERENCES hospital(id),
  transfer_request_id int REFERENCES transfer_request(id),
  CHECK (NOT isempty(shelf_life) AND lower_inc(shelf_life)),
  -- The same donor may not have two overlapping 8-week windows:
  -- the database itself enforces the minimum gap between donations.
  CONSTRAINT one_donation_per_8_weeks
    EXCLUDE USING gist (donor_id WITH =, donation_window WITH &&)
);
