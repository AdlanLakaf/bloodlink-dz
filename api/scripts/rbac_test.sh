#!/bin/sh
# End-to-end RBAC checks (39). WRITES DATA (a request, a donor, a key, a
# facility): run against a local or test database, not the demo one.
# Usage: sh scripts/rbac_test.sh http://localhost:3001
B=$1; PW='BloodLink-demo-2026'; pass=0; fail=0
j() { python -c "import sys,json; d=json.load(sys.stdin); print($1)"; }
check() { # name expected actual
  if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1 (want $2, got $3)"; fi; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
login() { curl -s -X POST "$B/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$1\",\"password\":\"$PW\"}" | j "d['token']"; }

check "login wrong password -> 401" 401 $(code -X POST "$B/auth/login" -H 'content-type: application/json' -d '{"email":"manager@bloodlink.dz","password":"nope"}')
M=$(login manager@bloodlink.dz); H=$(login hospital3@bloodlink.dz)
C_ID=$(curl -s "$B/hospitals" -H "Authorization: Bearer $M" | j "[h['id'] for h in d if h['type']=='CTS'][0]")
C=$(login centre$C_ID@bloodlink.dz)
check "no credentials -> 401" 401 $(code "$B/stock")
check "me as hospital" hospital $(curl -s "$B/auth/me" -H "Authorization: Bearer $H" | j "d['role']")
check "manager sees users" 200 $(code "$B/users" -H "Authorization: Bearer $M")
check "hospital cannot list users -> 403" 403 $(code "$B/users" -H "Authorization: Bearer $H")
check "manager cannot list donors (RLS: 0)" 0 $(curl -s "$B/donors" -H "Authorization: Bearer $M" | j "d['total']")
check "centre sees its 60 donors" 60 $(curl -s "$B/donors" -H "Authorization: Bearer $C" | j "d['total']")
check "centre cannot create a request -> 403" 403 $(code -X POST "$B/requests" -H "Authorization: Bearer $C" -H 'content-type: application/json' -d '{"blood_type":"O+","quantity":2}')
RID=$(curl -s -X POST "$B/requests" -H "Authorization: Bearer $H" -H 'content-type: application/json' -d '{"blood_type":"O+","quantity":2,"urgency":"urgent"}' | j "d['id']")
check "hospital created request" yes $( [ -n "$RID" ] && echo yes)
check "centre can fill it" yes $(curl -s "$B/requests/fillable" -H "Authorization: Bearer $C" | j "'yes' if any(r['id']==$RID for r in d) else 'no'")
check "centre cannot fulfil from another supplier -> 403" 403 $(code -X POST "$B/requests/$RID/fulfil" -H "Authorization: Bearer $C" -H 'content-type: application/json' -d '{"supplier_id":1}')
check "centre fulfils from own stock" fulfilled $(curl -s -X POST "$B/requests/$RID/fulfil" -H "Authorization: Bearer $C" -H 'content-type: application/json' -d '{}' | j "d['status']")
DID=$(curl -s -X POST "$B/donors" -H "Authorization: Bearer $C" -H 'content-type: application/json' -d '{"full_name":"Test Donor","blood_type":"A+","sex":"F","birth_date":"1990-05-01"}' | j "d['id']")
check "centre registers donor" yes $( [ -n "$DID" ] && echo yes)
check "hospital cannot see centre's donor -> 404" 404 $(code "$B/donors/$DID" -H "Authorization: Bearer $H")
check "centre edits donor" "Test Donor B" "$(curl -s -X PUT "$B/donors/$DID" -H "Authorization: Bearer $C" -H 'content-type: application/json' -d '{"full_name":"Test Donor B","blood_type":"A+","sex":"F","birth_date":"1990-05-01"}' | j "d['full_name']")"
check "donation" 201 $(code -X POST "$B/donations" -H "Authorization: Bearer $C" -H 'content-type: application/json' -d "{\"donor_id\":$DID}")
check "second donation -> 409" 409 $(code -X POST "$B/donations" -H "Authorization: Bearer $C" -H 'content-type: application/json' -d "{\"donor_id\":$DID}")
BAG=$(curl -s "$B/bags?status=available&limit=1" -H "Authorization: Bearer $C" | j "d['bags'][0]['id']")
check "centre marks bag used" used $(curl -s -X PATCH "$B/bags/$BAG" -H "Authorization: Bearer $C" -H 'content-type: application/json' -d '{"status":"used"}' | j "d['status']")
check "hospital cannot touch centre bag -> 404" 404 $(code -X PATCH "$B/bags/$BAG" -H "Authorization: Bearer $H" -H 'content-type: application/json' -d '{"status":"expired"}')
check "erase donor" 200 $(code -X DELETE "$B/donors/$DID" -H "Authorization: Bearer $C")
# API keys
K=$(curl -s -X POST "$B/api-keys" -H "Authorization: Bearer $H" -H 'content-type: application/json' -d '{"name":"Test system","scope":"read"}')
KEY=$(echo "$K" | j "d['key']"); KID=$(echo "$K" | j "d['id']")
check "hospital key request is pending" pending $(echo "$K" | j "d['status']")
check "pending key cannot be used -> 401" 401 $(code "$B/stock" -H "X-API-Key: $KEY")
check "hospital cannot approve -> 403" 403 $(code -X POST "$B/api-keys/$KID/approve" -H "Authorization: Bearer $H")
check "manager approves" active $(curl -s -X POST "$B/api-keys/$KID/approve" -H "Authorization: Bearer $M" | j "d['status']")
check "approved key reads" 200 $(code "$B/stock" -H "X-API-Key: $KEY")
check "read-only key cannot write -> 403" 403 $(code -X POST "$B/requests" -H "X-API-Key: $KEY" -H 'content-type: application/json' -d '{"blood_type":"O+","quantity":1}')
check "key cannot manage keys -> 403" 403 $(code "$B/api-keys" -H "X-API-Key: $KEY")
check "hospital sees only own keys" "[3]" "$(curl -s "$B/api-keys" -H "Authorization: Bearer $H" | j "sorted(set(k['facility_id'] for k in d))" | tr -d ' ')"
check "hospital revokes own key" revoked $(curl -s -X POST "$B/api-keys/$KID/revoke" -H "Authorization: Bearer $H" | j "d['status']")
check "revoked key -> 401" 401 $(code "$B/stock" -H "X-API-Key: $KEY")
check "old demo key still works" 200 $(code "$B/stock" -H "X-API-Key: bl_demo_3")
# users & facilities
check "manager creates centre user on a CHU -> 409 (trigger)" 409 $(code -X POST "$B/users" -H "Authorization: Bearer $M" -H 'content-type: application/json' -d '{"email":"x@y.dz","full_name":"X","role":"centre","facility_id":1,"password":"long-enough-pw"}')
FID=$(curl -s -X POST "$B/hospitals" -H "Authorization: Bearer $M" -H 'content-type: application/json' -d '{"name":"EPH Test","type":"EPH","wilaya_code":23,"phone":"+213 38 00 00 00"}' | j "d['id']")
UID_=$(curl -s -X POST "$B/users" -H "Authorization: Bearer $M" -H 'content-type: application/json' -d "{\"email\":\"Test.User@bloodlink.dz\",\"full_name\":\"T\",\"role\":\"hospital\",\"facility_id\":$FID,\"password\":\"long-enough-pw\"}" | j "d['id']")
check "duplicate email -> 409" 409 $(code -X POST "$B/users" -H "Authorization: Bearer $M" -H 'content-type: application/json' -d "{\"email\":\"test.user@bloodlink.dz\",\"full_name\":\"T\",\"role\":\"hospital\",\"facility_id\":$FID,\"password\":\"long-enough-pw\"}")
check "facility with staff cannot be deleted -> 409" 409 $(code -X DELETE "$B/hospitals/$FID" -H "Authorization: Bearer $M")
check "deactivate user" false $(curl -s -X PATCH "$B/users/$UID_" -H "Authorization: Bearer $M" -H 'content-type: application/json' -d '{"active":false}' | j "str(d['active']).lower()")
check "delete user" 200 $(code -X DELETE "$B/users/$UID_" -H "Authorization: Bearer $M")
check "delete empty facility" 200 $(code -X DELETE "$B/hospitals/$FID" -H "Authorization: Bearer $M")
check "logout" 204 $(code -X POST "$B/auth/logout" -H "Authorization: Bearer $H")
check "token dead after logout -> 401" 401 $(code "$B/auth/me" -H "Authorization: Bearer $H")
echo "passed $pass, failed $fail"
