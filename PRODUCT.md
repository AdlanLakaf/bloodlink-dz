# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Primary: the national blood-stock coordinator, at a desk in an office in daylight, checking where blood is short across Algeria's 69 wilayas and arranging transfers between hospital blood banks. Secondary: hospital blood-bank staff, who record donations and see their own stock and donors. Evaluation audience: the Master 1 "Advanced Databases" teachers (Dr. Klai), who watch a 10–15 minute live demo and grade the database work.

## Product Purpose
BloodLink DZ puts every hospital blood bank's stock in one shared cloud PostgreSQL database, so shortages in one wilaya and bags expiring unused in another become visible at once instead of through phone calls. Success: the coordinator can see which wilaya/blood-group pairs are critically short, find the best hospital to supply a request, and fulfil it in a few clicks; the demo proves each database feature working live.

## Positioning
It is a university mini-project whose real subject is the database: every screen is evidence of an object-relational PostgreSQL feature (range types, exclusion constraint, row-level security, SQL functions, window ranking). Each card can reveal the exact SQL that produced it.

## Operating Context
- Three pages: Overview (national), Requests (open requests, ranked suppliers, fulfil), Hospital (one hospital's stock, new donation, its donors).
- The dashboard calls only the BloodLink REST API, server-side, with an API key kept in an env var; it never touches the database.
- The live demo flow: overview → record a donation → find suppliers for an O− request → fulfil it → switch hospital to show row-level security (different donors for different hospitals).
- Deployed on Railway (EU West) next to the API.

## Capabilities and Constraints
- API endpoints: Q1 POST /donations, Q2 GET /stock, Q3 POST /requests/:id/fulfil, Q4 DELETE /donors/:id, Q5 GET /requests/:id/suppliers, Q6 GET /shortages; support reads GET /requests, GET /hospitals, GET /donors (RLS-filtered).
- Hospital actions (donation, donors list, erase) use that hospital's demo key server-side; coordinator actions use the coordinator key. The coordinator sees no donor rows by design.
- Every card has a "Show SQL" toggle showing the static SQL text of its query.
- Out of scope: user accounts, login, maps requiring external tiles, mobile app.
- Terminology: wilaya, CHU / EPH, blood group (O−, O+, A−, A+, B−, B+, AB−, AB+), red cells / plasma / platelets, days of supply, transfer request, urgency (normal, urgent, emergency).
- Language: English.
- Deadline 16 Dec 2026.

## Brand Commitments
- Calm neutral base, light and dark themes. Light is the default (office daylight).
- Red means only one thing: critical shortage.
- Tabular numbers; chart titles state the finding (e.g. "4 wilayas have no B− left").

## Evidence on Hand
All data is synthetic (69 real wilayas; 30 hospitals, 10,000 donors, 40,000 bags generated with a fixed seed). It must be labelled synthetic where a visitor could take it for real. Real benchmark timings are in db/results/benchmark.md. No logos, photos or testimonials exist; none may be invented.

## Product Principles
1. The database is the hero: show the SQL, the constraint, the rule enforced, not decoration.
2. Make the shortage obvious first; everything else is quieter.
3. One click from a problem to its fix (shortage → request → ranked supplier → fulfil).
4. Errors are information: a refused donation or a hidden donor is shown as the database rule that caused it.

## Accessibility & Inclusion
Readable on a classroom projector as well as a desk screen: strong contrast, no meaning carried by colour alone (shortage also stated in text).
