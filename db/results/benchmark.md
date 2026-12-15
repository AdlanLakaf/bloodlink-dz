# Railway benchmark — 14 Dec 2026

Server: Railway PostgreSQL 18.7, region EU West (`europe-west4`, Amsterdam), project `bloodlink-dz`.
(First deployed in `sfo`; moved to EU West because the round trip from Algeria was ~201 ms there, ~51 ms here.)
Data: 69 wilayas, 30 hospitals, 10,000 donors, 60 staff, 500 requests, 40,000 bags, 23 MB.
Method: `db/07_queries.sql` run 3 times without the secondary indexes, then 3 times after
`db/06_indexes.sql`. Times are server-side (`EXPLAIN ANALYZE` "Execution Time"; Q3 procedure
measured with `clock_timestamp()` inside the server). Median of 3 runs.
Raw outputs: `railway_noidx_*.txt`, `railway_idx_*.txt`.

| Query | Without indexes (ms) | With indexes (ms) | Plan change | End-to-end via API (ms) |
|---|---|---|---|---|
| Q1 record a donation | 1.50 | 1.92 | none: single-row insert, time is in the trigger and FK checks | |
| Q2 stock of one hospital | 2.16 | 0.55 | Seq Scan → Bitmap Index Scan on `bag_stock_idx` | 111 |
| Q3 bag-picking step | 1.97 | 0.18 | Seq Scan → Bitmap Index Scan on `bag_stock_idx` | |
| Q3 whole procedure | 3.67 | 1.59 | follows the picking step | |
| Q4 erase a donor | 0.42 | 0.55 | none: primary key lookup; SET NULL uses the exclusion constraint's GiST index | |
| Q5 rank suppliers | 3.06 | 1.01 | Seq Scan → Bitmap Index Scan on `bag_available_life_gist` | 109 |
| Q6 days of supply | 3.70 | 3.66 | GiST index used for stock; `request_recent_idx` NOT used (500 rows: a seq scan is cheaper) | 114 |

End-to-end = HTTPS call from a laptop in Algeria to the API on Railway (EU West), median of 11 calls
(`api_end_to_end.txt`). It includes the API key lookup, the transaction with `set_config`, and the network.
Q1–Q4 times under 2 ms change by run-to-run noise only: they touch one row by primary key.

Network round trip laptop (Algeria) → Railway proxy: ~51 ms per statement (`railway_round_trip.txt`).

Tests (from the same runs):
- 2nd donation within 8 weeks → `conflicting key value violates exclusion constraint "one_donation_per_8_weeks"`.
- As `bloodlink_api`: hospital 3 sees 495 donors; deleting other hospitals' donors → `DELETE 0`; coordinator (`''`) sees 0.
- `pg_dump` backup from Railway: 1.6 MB, 8 tables with data.
