# BloodLink DZ — Cloud Database Mini-Project Decisions

Dec 13, 2026

## The project on one page

**BloodLink DZ is one cloud PostgreSQL database that holds the blood-bag stock of hospital blood banks across Algeria, reached through a small API.**

**Problem.** Each hospital blood bank tracks its stock on its own. In an emergency, staff phone other hospitals one by one, while bags expire unused elsewhere (red cells last about 42 days).

**What we build**

- An object-relational database on Railway: 8 tables, user-defined types, inheritance, range types, SQL functions.
- A thin REST API, the only door to the database. Hospital software can use it with an API key.
- A 3-page dashboard for the national coordinator.

**Kept out on purpose:** rate limiting, audit logs, mobile app, real patient data. Each is real-world work, but none adds anything to an Advanced Databases grade.

**Scope change (15 Dec 2026, team decision):** user accounts were first kept out. The team then added logins, three roles (system manager, hospital staff, transfusion-centre staff) and API keys that staff request and a manager approves, because a dashboard shared by many hospitals is not credible without them. It is built so the database does the enforcing, which keeps it on-topic: bcrypt with pgcrypto, column privileges that hide password hashes, a SECURITY DEFINER login function, row-level security with separate SELECT/INSERT/UPDATE policies on `api_key`, and triggers for cross-table rules. See `db/08_access.sql`.

## Why a cloud object-relational database

**Why the cloud.** Hospitals in 69 wilayas must read and write one shared stock at any hour. A server inside one hospital would be a single point of failure for all the others. A managed cloud database gives availability, backups and scaling without a hospital running a server room.

**Why object-relational.** The data is strongly linked (bag → donor → hospital) and needs ACID transactions, because a bag must never be given out twice. That calls for a relational base. On top of it, object features model the domain more precisely: a blood group is a type, a shelf life is a time range, a donor is a kind of person.

**Why not NoSQL.** A document store like MongoDB is built for flexible, loosely linked data. Ours has a fixed shape and strict consistency needs, so its strengths don't apply here. Say this in Part 1, point 7.

## Decisions and reasons

Eight decisions, each with the reason it was made and the option it beat.

| # | Decision | Choice | Why | Rejected |
| --- | --- | --- | --- | --- |
| D1 | Database model | Object-relational | Linked data + ACID, plus types and inheritance that fit the domain | Document NoSQL: weaker consistency, not needed flexibility |
| D2 | Engine | PostgreSQL 16+ | Most complete open-source object-relational DBMS; team knows it | MySQL: no inheritance, range types or exclusion constraints |
| D3 | Cloud provider | Railway | Team already subscribes; one-click Postgres; app and database on one private network | AWS RDS: more features, more setup and cost (used as the comparison in Part 1) |
| D4 | Service model | Managed database (PaaS) | Railway runs servers and patching; the team manages only schema and data | Postgres on a VM (IaaS): more work, nothing new to learn |
| D5 | Access | A thin REST API (Fastify, TypeScript) in front of the database | One door for the dashboard and hospital software; the database is never public | Frontend querying the database: no safe way to let other systems in |
| D6 | SQL in code | Raw parameterised SQL with `pg`, no ORM | The SQL in the report is the SQL that runs; `$1` parameters block injection | ORM (Prisma): hides the SQL and the object-relational features |
| D7 | Security | API keys (stored hashed) + row-level security + a non-superuser role | Two layers: the API checks the key, the database hides other hospitals' donors | API-only checks: one missed `WHERE` leaks health data |
| D8 | Data | Synthetic donors, real wilaya list, generated in SQL with a fixed seed | Real donor data is protected by Law 18-07; a seed makes every run identical | Python + Faker: an extra language for no gain |

## Data model

Eight tables. `blood_bag` is at the centre because every query touches it; `person` is an inheritance parent for `donor` and `staff`.

```mermaid
erDiagram
    PERSON ||--|| DONOR : "INHERITS (parent)"
    PERSON ||--|| STAFF : "INHERITS (parent)"
    WILAYA ||--o{ HOSPITAL : contains
    HOSPITAL ||--o{ DONOR : registers
    HOSPITAL ||--o{ STAFF : employs
    HOSPITAL ||--o{ BLOOD_BAG : holds
    HOSPITAL ||--o{ TRANSFER_REQUEST : "requests / supplies (2 FKs)"
    DONOR |o--o{ BLOOD_BAG : "gives (ON DELETE SET NULL)"
    TRANSFER_REQUEST |o--o{ BLOOD_BAG : fulfils
    PERSON { int id
             text full_name
             contact_info contact "composite type"
             timestamptz created_at }
    DONOR { int id PK "declared on child"
            blood_group blood_type "ENUM"
            char sex
            date birth_date
            timestamptz last_donation_at
            int hospital_id FK "RLS: own hospital only" }
    STAFF { int id PK "declared on child"
            staff_role job "ENUM"
            int hospital_id FK }
    WILAYA { smallint code PK
             text name
             text region }
    HOSPITAL { int id PK
               text name
               text type "CHU or EPH"
               contact_info contact "composite type"
               text api_key_hash "SHA-256"
               smallint wilaya_code FK }
    BLOOD_BAG { bigint id PK
                blood_group blood_type "ENUM"
                component component "ENUM"
                bag_status status "ENUM"
                tstzrange shelf_life "GiST index"
                tstzrange donation_window "EXCLUDE per donor"
                int donor_id FK "nullable"
                int hospital_id FK
                int transfer_request_id FK "nullable" }
    TRANSFER_REQUEST { int id PK
                       int requesting_hospital_id FK
                       int supplying_hospital_id FK
                       blood_group blood_type "ENUM"
                       int quantity
                       urgency urgency "ENUM"
                       request_status status "ENUM"
                       jsonb details }
    COMPATIBILITY { blood_group recipient_type PK
                    blood_group donor_type PK }
```

`compatibility` has no foreign key: it is joined to `blood_bag` by value on `blood_type`. `donor` is protected by row-level security. `person` is an inheritance parent, not a foreign-key target.

**The five object-relational features, and why each one**

| Feature | Where | Why it beats plain columns |
| --- | --- | --- |
| User-defined types | ENUMs `blood_group`, `component`, `bag_status`, `urgency`, `staff_role`; composite type `contact_info (phone, email, address)` | Valid values are defined once and reused; a wrong blood group can't be stored. Contact details have one shape everywhere and are read as `(contact).phone`. |
| Table inheritance | `donor` and `staff` `INHERITS (person)` | Shared columns written once. `SELECT * FROM person` lists donors and staff together; `FROM ONLY person` skips them. |
| Range type | `blood_bag.shelf_life tstzrange`, GiST index | A period is one value with operators: `shelf_life @> now()` means "usable now". |
| Exclusion constraint | `EXCLUDE USING gist (donor_id WITH =, donation_window WITH &&)` | The database refuses a second donation by the same donor within 8 weeks. UNIQUE and CHECK can't express this. Needs `btree_gist`. |
| SQL functions (methods) | `fn_find_suppliers()` (Q5), procedure `sp_fulfil_request()` (Q3), trigger on new bags (Q1) | Logic lives with the data; the API calls one function and every client gets the same rule. |

**Two limits of inheritance, for the evaluation:** keys and foreign keys are not inherited, so each child declares its own; and a query through `person` does not apply the child's row-level security, so the API gets no access to `person` at all.

`transfer_request.details` is a JSONB column for whatever extra fields a hospital's own software sends.

## Dataset

Real public reference data plus synthetic personal data, all generated by one SQL script with a fixed seed (`setseed`), so every run gives the same rows.

| Table | Rows | Source |
| --- | --- | --- |
| wilaya | 69 | Real: official list of wilayas, with region |
| hospital | 30 | Synthetic, CHU/EPH naming pattern |
| compatibility | 27 | Real: standard ABO/Rh red-cell rules |
| donor | 10,000 | Synthetic Algerian names |
| staff | 60 | Synthetic, 2 per hospital |
| blood\_bag | 40,000 | Synthetic, 12 months of collections |
| transfer\_request | 500 | Synthetic |

**Rules in the generator:** blood-group shares follow typical population frequencies (O+ most common, AB− rarest); red cells expire 42 days after collection; a donor gives at most every 8 weeks. 40,000 bags is enough for an index to change the `EXPLAIN ANALYZE` plan visibly, which is the performance evidence for the evaluation.

## Queries and API endpoints

Six operations cover the brief (CRUD + one complex query). Each one is also an API endpoint, so the API stays as small as the query list.

| # | Type | Operation | Endpoint | Database feature shown |
| --- | --- | --- | --- | --- |
| Q1 | Create | Record a donation | `POST /donations` | Trigger updates the donor; exclusion constraint refuses a donation within 8 weeks |
| Q2 | Read | Stock of a hospital by blood group | `GET /stock` | `GROUP BY` with `FILTER`, range operator `@> now()` |
| Q3 | Update | Fulfil a request: reserve the oldest compatible bags | `POST /requests/{id}/fulfil` | Procedure with a transaction and `FOR UPDATE SKIP LOCKED` (no bag given twice) |
| Q4 | Delete | Erase a donor; their bags stay | `DELETE /donors/{id}` | `ON DELETE SET NULL`; RLS only lets a hospital erase its own donors |
| Q5 | Complex | Rank hospitals that can supply a request | `GET /requests/{id}/suppliers` | Function with CTEs, 4-table join, compatibility lookup, `RANK()` window |
| Q6 | Analytics | Days of supply per wilaya and blood group | `GET /shortages` | Aggregation over 30 days of use |

**Q5, the complex query.** Same-region hospitals rank first, then those with the most compatible usable bags, then those whose bags expire soonest, so blood is used before it is wasted.

```sql
CREATE FUNCTION fn_find_suppliers(p_request int)
RETURNS TABLE (hospital text, wilaya text, bags bigint, first_expiry timestamptz, rank bigint)
LANGUAGE sql STABLE AS $$
  WITH req AS (                       -- the request and its region
    SELECT r.blood_type, r.quantity, r.requesting_hospital_id, w.region
    FROM transfer_request r
    JOIN hospital h ON h.id = r.requesting_hospital_id
    JOIN wilaya   w ON w.code = h.wilaya_code
    WHERE r.id = p_request
  ), stock AS (                       -- compatible bags usable now, per hospital
    SELECT b.hospital_id, count(*) AS bags, min(upper(b.shelf_life)) AS first_expiry
    FROM blood_bag b
    JOIN compatibility c ON c.donor_type = b.blood_type
    JOIN req ON c.recipient_type = req.blood_type
    WHERE b.status = 'available' AND b.shelf_life @> now()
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
  ORDER BY 5 LIMIT 5;
$$;
```

Run every query with `EXPLAIN ANALYZE` before and after adding the indexes, and keep both timings for the evaluation.

## Architecture and security

Three services in one Railway project. Only the API reaches the database, over Railway's private network; the dashboard and hospital software both go through the API.

```mermaid
flowchart LR
    B["Browser<br/>coordinator, teachers"] -- HTTPS --> N
    H["Hospital software<br/>external systems"] -- "HTTPS + X-API-Key" --> A
    subgraph R["Railway project"]
        N["Next.js frontend<br/>coordinator view<br/>calls the API only"] -- "X-API-Key" --> A["API service (Fastify)<br/>6 endpoints<br/>keys stored hashed<br/>sets app.hospital_id"]
        A -- "private network<br/>role: bloodlink_api" --> P[("PostgreSQL 16+<br/>object-relational<br/>types, ranges, inheritance<br/>RLS, SQL functions")]
    end
    L["Team laptop<br/>psql db/01-06 .sql<br/>pg_dump backup"] -- "psql over TCP proxy" --> P
```

**The API, kept thin.** Fastify (TypeScript) with the six endpoints from the query table, each running one parameterised query or SQL function. Every caller sends a key in the `X-API-Key` header: each hospital has one, and the coordinator dashboard has one. No user accounts, sessions or extra API features: they would add work without adding database content.

**Security, in five points (Part 1, point 5 and Part 2, point 7)**

1. **API keys:** stored only as SHA-256 hashes in `hospital.api_key_hash`; a stolen database copy doesn't reveal working keys.
2. **Row-level security:** the API sets `app.hospital_id` from the key on every request; the policy on `donor` then shows each hospital only its own donors, even if an endpoint has a bug.
3. **Least privilege:** the API connects as `bloodlink_api`, which can read and write rows but not change the schema or bypass RLS (superusers bypass it, so never connect as `postgres`).
4. **Injection and transport:** only `$1`-style parameters; HTTPS to the services, TLS to the database.
5. **Data residency:** Law 18-07 requires authorisation from the national authority (ANPDP) to send personal data abroad. Railway is hosted outside Algeria, so the project uses synthetic data; say so in the report.

## Dashboard

Three pages for the national coordinator. Each card has a **Show SQL** toggle that reveals the query behind it, so the UI doubles as evidence for a databases grade.

| Page | What it shows | Queries |
| --- | --- | --- |
| Overview | KPIs (bags available, wilayas short, bags expiring in 7 days, open requests); days of supply per wilaya; stock by blood group | Q2, Q6 |
| Requests | Open requests; "Find supplier" with the ranked list; "Fulfil" button | Q3, Q5 |
| Hospital | One hospital's stock and a "New donation" form | Q1, Q2 |

**Look:** calm neutral base, light and dark; red only for critical shortage; tabular numbers; chart titles that state the finding. Build it with the team's skills (*impeccable*, *taste*, *ux-ui-pro-designer*).

## Report plan and 3-day plan

The report fits in 20 pages: 8 for theory, 10 for the implementation, 2 for the opening and closing.

| Section | Pages | Main content |
| --- | --- | --- |
| Introduction | 1 | The problem and the goal |
| Part 1.1 Context: from on-premise to cloud | 1 | Scalability, availability, cost, maintenance |
| Part 1.2 Deployment and service models | 1.5 | DBaaS vs VM; IaaS, PaaS, SaaS; public, private, hybrid |
| Part 1.3 Types of cloud databases | 1.5 | Relational, object-relational, NoSQL families |
| Part 1.4 Architecture and mechanisms | 1.5 | Distribution, replication, consistency, elasticity, fault tolerance |
| Part 1.5 Security and governance | 1 | Access control, privacy, Law 18-07 |
| Part 1.6 Provider comparison | 1 | Railway vs AWS RDS vs MongoDB Atlas |
| Part 1.7 Choice of application | 0.5 | Why a cloud object-relational database fits |
| Part 2.1–2.2 Problem and dataset | 1.5 | The project on one page; dataset table |
| Part 2.3 Design | 3 | Decisions table, schema diagram, object-relational features, architecture |
| Part 2.4 Cloud setup | 1 | Railway screenshots, roles, connection |
| Part 2.5 Implementation | 2 | Script overview, Q5 code, the API in a few lines |
| Part 2.6 Results | 1.5 | Outputs of Q1–Q6 with one-line readings |
| Part 2.7 Evaluation | 1 | `EXPLAIN ANALYZE` timings, scaling limits, monthly cost from Railway's usage page, security, difficulties |
| Conclusion and references | 1 | — |

**Repository**

```text
db/01_types.sql      ENUMs, contact_info, btree_gist
db/02_schema.sql     tables, inheritance, ranges, exclusion constraint, indexes
db/03_functions.sql  fn_find_suppliers, sp_fulfil_request, trigger
db/04_security.sql   role bloodlink_api, row-level security
db/05_seed.sql       reference + synthetic data (setseed)
db/06_queries.sql    Q1–Q6 with EXPLAIN ANALYZE
api/                 Fastify, 6 endpoints
web/                 Next.js dashboard, 3 pages
```

**Plan**

| Day | Build | Write |
| --- | --- | --- |
| Sun 13 Dec (tonight) | Railway project + Postgres; `01_types.sql`, `02_schema.sql` | Split Part 1 between members |
| Mon 14 Dec | Functions, security, seed, queries; API endpoints | Part 1 |
| Tue 15 Dec | Dashboard; `pg_dump` backup | Part 2 with real outputs; slides |
| Wed 16 Dec | Rehearse the demo twice | Submit |

**Demo (about 5 minutes):** overview → record a donation and watch the stock change → try a second donation from the same donor and show the exclusion constraint refuse it → "Find supplier" and fulfil a request → call `DELETE /donors/{id}` with another hospital's key and get 404, because row-level security hides that donor → `SELECT * FROM person` to show inheritance.

## Sources

- [Railway docs: Postgres backups and restores](https://docs.railway.com/guides/postgres-backups-restores)
- [DLA Piper: Data protection in Algeria (Law 18-07, amended by Law 25-11)](https://www.dlapiperdataprotection.com/index.html?c=DZ&t=law)
- [Gide: Algerian rules on transfer of personal data abroad](https://www.gide.com/en/news-insights/protection-of-personal-data-focus-on-algerian-regulations/)
