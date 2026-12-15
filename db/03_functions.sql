-- =====================================================================
-- BloodLink DZ · 03_functions.sql
-- SQL functions, a procedure and a trigger (object-relational feature #5:
-- "methods" that live with the data, so every client gets the same rule).
-- =====================================================================

-- Q1 support: every new bag gets its 8-week donation window, and the donor's
-- last_donation_at is updated. The exclusion constraint then does the check.
CREATE FUNCTION trg_bag_before_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.donor_id IS NOT NULL THEN
    NEW.donation_window := tstzrange(lower(NEW.shelf_life),
                                     lower(NEW.shelf_life) + interval '56 days');
    UPDATE donor
       SET last_donation_at = greatest(coalesce(last_donation_at, '-infinity'),
                                       lower(NEW.shelf_life))
     WHERE id = NEW.donor_id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER bag_before_insert
BEFORE INSERT ON blood_bag
FOR EACH ROW EXECUTE FUNCTION trg_bag_before_insert();

-- Q5: rank the hospitals that can supply a request.
-- Same region first, then most compatible usable bags, then soonest expiry
-- (so blood is used before it is wasted).
CREATE FUNCTION fn_find_suppliers(p_request int)
RETURNS TABLE (hospital text, wilaya text, bags bigint, first_expiry timestamptz, rank bigint)
LANGUAGE sql STABLE AS $$
  WITH req AS (                                   -- the request and its region
    SELECT r.blood_type, r.quantity, r.requesting_hospital_id, w.region
    FROM transfer_request r
    JOIN hospital h ON h.id = r.requesting_hospital_id
    JOIN wilaya   w ON w.code = h.wilaya_code
    WHERE r.id = p_request
  ), stock AS (                                   -- compatible red cells usable now, per hospital
    SELECT b.hospital_id, count(*) AS bags, min(upper(b.shelf_life)) AS first_expiry
    FROM blood_bag b
    JOIN compatibility c ON c.donor_type = b.blood_type
    JOIN req ON c.recipient_type = req.blood_type
    WHERE b.status = 'available' AND b.component = 'red_cells'
      AND b.shelf_life @> now()                   -- range operator: usable now
      AND b.hospital_id <> req.requesting_hospital_id
    GROUP BY b.hospital_id
  )
  SELECT h.name, w.name, s.bags, s.first_expiry,
         rank() OVER (ORDER BY (w.region = req.region) DESC, s.bags DESC, s.first_expiry)
  FROM stock s
  JOIN hospital h ON h.id = s.hospital_id
  JOIN wilaya   w ON w.code = h.wilaya_code
  CROSS JOIN req
  WHERE s.bags >= req.quantity
  ORDER BY 5
  LIMIT 5;
$$;

-- Q3: fulfil a request from one supplier, atomically.
-- FOR UPDATE ... SKIP LOCKED: two staff fulfilling at the same moment can
-- never reserve the same bag. Any failure rolls the whole call back.
CREATE PROCEDURE sp_fulfil_request(p_request int, p_supplier int)
LANGUAGE plpgsql AS $$
DECLARE
  r transfer_request%ROWTYPE;
  n int;
BEGIN
  SELECT * INTO r FROM transfer_request
   WHERE id = p_request AND status = 'open'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request % is not open', p_request;
  END IF;

  WITH picked AS (
    SELECT b.id
    FROM blood_bag b
    JOIN compatibility c ON c.donor_type = b.blood_type
                        AND c.recipient_type = r.blood_type
    WHERE b.hospital_id = p_supplier
      AND b.status = 'available' AND b.component = 'red_cells'
      AND b.shelf_life @> now()
    ORDER BY upper(b.shelf_life)                  -- oldest first
    LIMIT r.quantity
    FOR UPDATE OF b SKIP LOCKED
  )
  UPDATE blood_bag bb
     SET status = 'reserved',
         hospital_id = r.requesting_hospital_id,
         transfer_request_id = r.id
    FROM picked
   WHERE bb.id = picked.id;
  GET DIAGNOSTICS n = ROW_COUNT;

  IF n < r.quantity THEN
    RAISE EXCEPTION 'supplier % has only % of % compatible bags', p_supplier, n, r.quantity;
  END IF;

  UPDATE transfer_request
     SET status = 'fulfilled', supplying_hospital_id = p_supplier, fulfilled_at = now()
   WHERE id = r.id;
END $$;
