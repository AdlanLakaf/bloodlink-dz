-- =====================================================================
-- BloodLink DZ · 05_seed.sql
-- Real reference data + synthetic personal data.
-- setseed() + no parallel workers => the same rows on every run.
-- =====================================================================
-- This file is UTF-8 (Béjaïa, Sétif…). Why: psql on Windows otherwise reads
-- it in the console's code page and stores accented names double-encoded.
SET client_encoding = 'UTF8';
SET max_parallel_workers_per_gather = 0;
SELECT setseed(0.42);

-- 69 wilayas (58 + the 11 created in November 2025). Region = approximate
-- grouping used only to rank nearby suppliers.
INSERT INTO wilaya (code, name, region) VALUES
 (1,'Adrar','Sud'),(2,'Chlef','Ouest'),(3,'Laghouat','Sud'),(4,'Oum El Bouaghi','Est'),
 (5,'Batna','Est'),(6,'Béjaïa','Est'),(7,'Biskra','Sud'),(8,'Béchar','Sud'),
 (9,'Blida','Centre'),(10,'Bouira','Centre'),(11,'Tamanrasset','Sud'),(12,'Tébessa','Est'),
 (13,'Tlemcen','Ouest'),(14,'Tiaret','Ouest'),(15,'Tizi Ouzou','Centre'),(16,'Alger','Centre'),
 (17,'Djelfa','Centre'),(18,'Jijel','Est'),(19,'Sétif','Est'),(20,'Saïda','Ouest'),
 (21,'Skikda','Est'),(22,'Sidi Bel Abbès','Ouest'),(23,'Annaba','Est'),(24,'Guelma','Est'),
 (25,'Constantine','Est'),(26,'Médéa','Centre'),(27,'Mostaganem','Ouest'),(28,'M''Sila','Centre'),
 (29,'Mascara','Ouest'),(30,'Ouargla','Sud'),(31,'Oran','Ouest'),(32,'El Bayadh','Sud'),
 (33,'Illizi','Sud'),(34,'Bordj Bou Arréridj','Est'),(35,'Boumerdès','Centre'),(36,'El Tarf','Est'),
 (37,'Tindouf','Sud'),(38,'Tissemsilt','Ouest'),(39,'El Oued','Sud'),(40,'Khenchela','Est'),
 (41,'Souk Ahras','Est'),(42,'Tipaza','Centre'),(43,'Mila','Est'),(44,'Aïn Defla','Centre'),
 (45,'Naâma','Sud'),(46,'Aïn Témouchent','Ouest'),(47,'Ghardaïa','Sud'),(48,'Relizane','Ouest'),
 (49,'Timimoun','Sud'),(50,'Bordj Badji Mokhtar','Sud'),(51,'Ouled Djellal','Sud'),(52,'Béni Abbès','Sud'),
 (53,'In Salah','Sud'),(54,'In Guezzam','Sud'),(55,'Touggourt','Sud'),(56,'Djanet','Sud'),
 (57,'El M''Ghair','Sud'),(58,'El Meniaa','Sud'),
 (59,'Aflou','Sud'),(60,'El Abiodh Sidi Cheikh','Sud'),(61,'El Aricha','Ouest'),(62,'El Kantara','Sud'),
 (63,'Barika','Est'),(64,'Bou Saâda','Centre'),(65,'Bir El Ater','Est'),(66,'Ksar El Boukhari','Centre'),
 (67,'Ksar Chellala','Ouest'),(68,'Aïn Oussara','Centre'),(69,'Messaad','Sud');

-- Red-cell compatibility (27 pairs): which donor groups each recipient accepts.
INSERT INTO compatibility (recipient_type, donor_type)
SELECT r::blood_group, d::blood_group FROM (VALUES
 ('O-','O-'),
 ('O+','O-'),('O+','O+'),
 ('A-','O-'),('A-','A-'),
 ('A+','O-'),('A+','O+'),('A+','A-'),('A+','A+'),
 ('B-','O-'),('B-','B-'),
 ('B+','O-'),('B+','O+'),('B+','B-'),('B+','B+'),
 ('AB-','O-'),('AB-','A-'),('AB-','B-'),('AB-','AB-'),
 ('AB+','O-'),('AB+','O+'),('AB+','A-'),('AB+','A+'),('AB+','B-'),('AB+','B+'),('AB+','AB-'),('AB+','AB+')
) v(r, d);

-- 30 hospitals (synthetic names on the CHU / EPH pattern). Demo API key of
-- hospital n is 'bl_demo_n'; only its SHA-256 hash is stored.
INSERT INTO hospital (name, type, contact, wilaya_code)
SELECT t || ' ' || w.name, t,
       ROW('0' || (30 + w.code)::text || '000000',
           lower(t) || '.' || w.code || '@sante.example.dz',
           'Centre-ville, ' || w.name)::contact_info,
       w.code
FROM (VALUES
 (16,'CHU'),(31,'CHU'),(25,'CHU'),(23,'CHU'),(19,'CHU'),(13,'CHU'),(5,'CHU'),(9,'CHU'),
 (15,'CHU'),(6,'CHU'),(22,'CHU'),(35,'CHU'),
 (21,'EPH'),(24,'EPH'),(36,'EPH'),(41,'EPH'),(18,'EPH'),(43,'EPH'),(7,'EPH'),(30,'EPH'),
 (47,'EPH'),(8,'EPH'),(1,'EPH'),(11,'EPH'),(17,'EPH'),(26,'EPH'),(27,'EPH'),(2,'EPH'),
 (14,'EPH'),(39,'EPH')
) v(code, t)
JOIN wilaya w ON w.code = v.code
ORDER BY v.code = 16 DESC, t, w.code;
UPDATE hospital SET api_key_hash = encode(sha256(convert_to('bl_demo_' || id, 'UTF8')), 'hex');

-- 10,000 donors. Group shares approximate typical population frequencies.
-- Big CHUs (ids 1-12) register more donors than EPHs.
INSERT INTO donor (full_name, contact, blood_type, sex, birth_date, hospital_id)
SELECT fn[1 + floor(random() * array_length(fn, 1))::int] || ' ' ||
       ln[1 + floor(random() * array_length(ln, 1))::int],
       ROW('0' || (5 + floor(random() * 3))::int || lpad(floor(random() * 1e8)::int::text, 8, '0'),
           NULL, NULL)::contact_info,
       CASE WHEN g < 0.40 THEN 'O+' WHEN g < 0.70 THEN 'A+' WHEN g < 0.85 THEN 'B+'
            WHEN g < 0.89 THEN 'AB+' WHEN g < 0.94 THEN 'O-' WHEN g < 0.98 THEN 'A-'
            WHEN g < 0.995 THEN 'B-' ELSE 'AB-' END::blood_group,
       CASE WHEN random() < 0.6 THEN 'M' ELSE 'F' END,
       date '2008-01-01' - (floor(random() * 365 * 47))::int,     -- aged 18 to 65
       CASE WHEN random() < 0.6 THEN 1 + floor(random() * 12)::int
            ELSE 13 + floor(random() * 18)::int END
FROM generate_series(1, 10000) s,
     LATERAL (SELECT random() AS g WHERE s > 0) gg,
     LATERAL (SELECT ARRAY['Mohamed','Ahmed','Yacine','Amine','Karim','Sofiane','Bilal','Walid',
                           'Nadir','Rami','Fatima','Amina','Sarah','Meriem','Nour','Lina','Imane',
                           'Yasmine','Khadidja','Rania'] AS fn,
                     ARRAY['Benali','Bouzid','Haddad','Mansouri','Belkacem','Saidi','Rahmani',
                           'Cherif','Boudiaf','Ziani','Hamdi','Kaci','Meziane','Brahimi','Djebbar',
                           'Lounis','Toumi','Ouali','Messaoudi','Benyahia'] AS ln
             WHERE s > 0) names;

-- 60 staff, 2 per hospital.
INSERT INTO staff (full_name, job, hospital_id)
SELECT 'Staff ' || h.id || '-' || k,
       (ARRAY['nurse','doctor','lab_technician','manager'])[1 + floor(random() * 4)::int]::staff_role,
       h.id
FROM hospital h, generate_series(1, 2) k;

-- 500 transfer requests over the last 60 days.
INSERT INTO transfer_request (requesting_hospital_id, supplying_hospital_id, blood_type, quantity,
                              urgency, status, details, created_at, fulfilled_at)
SELECT req, CASE WHEN st = 'fulfilled' THEN 1 + (req + floor(random() * 29)::int) % 30 END,
       bt, q, ug, st, jsonb_build_object('source', 'seed'), t,
       CASE WHEN st = 'fulfilled' THEN t + interval '6 hours' END
FROM (
  SELECT 1 + floor(random() * 30)::int AS req,
         (ARRAY['O+','O+','O+','A+','A+','B+','O-','A-','AB+','B-'])[1 + floor(random() * 10)::int]::blood_group AS bt,
         1 + floor(random() * 6)::int AS q,
         (ARRAY['normal','normal','urgent','emergency'])[1 + floor(random() * 4)::int]::urgency AS ug,
         CASE WHEN x < 0.70 THEN 'fulfilled' WHEN x < 0.95 THEN 'open' ELSE 'cancelled' END::request_status AS st,
         now() - random() * interval '60 days' AS t
  FROM generate_series(1, 500) s, LATERAL (SELECT random() AS x WHERE s > 0) xx
) r;
UPDATE transfer_request SET supplying_hospital_id = 1 + supplying_hospital_id % 30
 WHERE supplying_hospital_id = requesting_hospital_id;

-- ~40,000 bags over 12 months. Each donor gets up to 6 donation slots at
-- least 60 days apart (so the 56-day exclusion constraint always holds);
-- 40,000 slots are kept at random.
INSERT INTO blood_bag (blood_type, component, status, shelf_life, donor_id, hospital_id)
SELECT d.blood_type, c.comp,
       CASE WHEN upper(c.life) > now() THEN
              CASE WHEN random() < 0.08 THEN 'reserved' ELSE 'available' END
            WHEN random() < 0.75 THEN 'used' ELSE 'expired' END::bag_status,
       c.life, d.id, d.hospital_id
FROM (
  SELECT d.id, s.slot,
         now() - interval '365 days' + (d.start_day + s.slot * (60 + d.gap)) * interval '1 day'
               + random() * interval '10 hours' AS collected,
         random() AS pick, random() AS cr
  FROM (SELECT id, floor(random() * 30)::int AS start_day, floor(random() * 6)::int AS gap
        FROM donor) d,
       generate_series(0, 5) s(slot)
) x
JOIN donor d ON d.id = x.id
CROSS JOIN LATERAL (
  SELECT CASE WHEN x.cr < 0.85 THEN 'red_cells' WHEN x.cr < 0.95 THEN 'plasma' ELSE 'platelets' END::component AS comp,
         tstzrange(x.collected, x.collected +
           CASE WHEN x.cr < 0.85 THEN interval '42 days' WHEN x.cr < 0.95 THEN interval '365 days'
                ELSE interval '5 days' END) AS life
) c
WHERE x.collected <= now()
ORDER BY x.pick
LIMIT 40000;

ANALYZE;
