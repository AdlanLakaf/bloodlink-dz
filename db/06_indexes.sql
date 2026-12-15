-- =====================================================================
-- BloodLink DZ · 06_indexes.sql
-- Secondary indexes, kept separate so their effect can be measured
-- (07_benchmark.sql runs the queries before and after this file).
-- =====================================================================

-- Q2 and Q3: a hospital's available stock by group.
CREATE INDEX bag_stock_idx ON blood_bag (hospital_id, status, blood_type);

-- Q5, Q6, "usable now": GiST index on the range column, only for available bags.
CREATE INDEX bag_available_life_gist ON blood_bag USING gist (shelf_life)
  WHERE status = 'available';

-- Q6: recent demand per hospital.
CREATE INDEX request_recent_idx ON transfer_request (requesting_hospital_id, created_at);

-- Foreign keys used in joins.
CREATE INDEX donor_hospital_idx ON donor (hospital_id);
CREATE INDEX hospital_wilaya_idx ON hospital (wilaya_code);

ANALYZE;
