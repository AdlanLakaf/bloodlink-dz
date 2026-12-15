#!/usr/bin/env bash
# =====================================================================
# BloodLink DZ API · smoke test. Read-only: every write it tries is one the
# database refuses, so the data is never changed.
#
#   API_URL=https://... COORDINATOR_API_KEY=... bash scripts/smoke.sh
#
# Defaults match the seed: donor 21 belongs to hospital 3 and gave blood in
# the last 30 days; donor 6 belongs to hospital 5.
# =====================================================================
set -uo pipefail
: "${API_URL:?set API_URL}" "${COORDINATOR_API_KEY:?set COORDINATOR_API_KEY}"
RECENT_DONOR="${RECENT_DONOR:-21}"
OTHER_DONOR="${OTHER_DONOR:-6}"
C="X-API-Key: $COORDINATOR_API_KEY"
# Hospital 3 key: the seed demo key locally; on a live deployment pass a real
# key (HOSPITAL_KEY), because the demo keys are public and revoked there.
H3="X-API-Key: ${HOSPITAL_KEY:-bl_demo_3}"
JSON="content-type: application/json"
fail=0

check() { # check <expected status> <label> <curl args...>
  local want=$1 label=$2; shift 2
  local got time
  read -r got time < <(curl -s -o /dev/null -w '%{http_code} %{time_total}' "$@")
  if [ "$got" = "$want" ]; then printf 'ok   %s  %-55s %ss\n' "$got" "$label" "$time"
  else printf 'FAIL %s (want %s)  %s\n' "$got" "$want" "$label"; fail=1; fi
}

check 401 "no key"                                   "$API_URL/stock"
check 401 "wrong key"                                -H "X-API-Key: nope" "$API_URL/stock"
check 200 "Q2 GET /stock (national)"                 -H "$C" "$API_URL/stock"
check 200 "Q2 GET /stock?hospital_id=3"              -H "$C" "$API_URL/stock?hospital_id=3"
check 200 "Q6 GET /shortages"                        -H "$C" "$API_URL/shortages"
check 200 "GET /hospitals"                           -H "$C" "$API_URL/hospitals"
check 200 "GET /requests?status=open"                -H "$C" "$API_URL/requests?status=open"
check 200 "GET /donors (hospital 3, RLS-filtered)"      -H "$H3" "$API_URL/donors?limit=5"
check 404 "Q5 suppliers of unknown request"          -H "$C" "$API_URL/requests/999999/suppliers"
check 403 "Q1 donation with coordinator key"         -H "$C"  -H "$JSON" -d '{"donor_id":1}' "$API_URL/donations"
check 400 "Q1 invalid body"                          -H "$H3" -H "$JSON" -d '{"donor_id":"x"}' "$API_URL/donations"
check 409 "Q1 donation within 8 weeks (exclusion)"   -H "$H3" -H "$JSON" -d "{\"donor_id\":$RECENT_DONOR}" "$API_URL/donations"
check 404 "Q1 other hospital's donor (RLS)"          -H "$H3" -H "$JSON" -d "{\"donor_id\":$OTHER_DONOR}" "$API_URL/donations"
check 404 "Q4 erase other hospital's donor (RLS)"    -X DELETE -H "$H3" "$API_URL/donors/$OTHER_DONOR"
check 404 "Q4 erase as coordinator (RLS: no donors)" -X DELETE -H "$C"  "$API_URL/donors/$OTHER_DONOR"
check 403 "Q3 fulfil from another hospital's stock"  -H "$H3" -H "$JSON" -d '{"supplier_id":5}' "$API_URL/requests/1/fulfil"
check 404 "Q3 fulfil unknown request"                -H "$C"  -H "$JSON" -d '{"supplier_id":5}' "$API_URL/requests/999999/fulfil"

# RLS shows up in the data, not only the status code.
n3=$(curl -s -H "$H3" "$API_URL/donors?limit=1" | sed -E 's/.*"total":([0-9]+).*/\1/')
nc=$(curl -s -H "$C"  "$API_URL/donors?limit=1" | sed -E 's/.*"total":([0-9]+).*/\1/')
if [ "$n3" -gt 0 ] && [ "$nc" = "0" ]; then echo "ok   RLS: hospital 3 sees $n3 donors, coordinator sees $nc"
else echo "FAIL RLS: hospital 3 sees $n3, coordinator sees $nc"; fail=1; fi

exit $fail
