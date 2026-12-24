#!/usr/bin/env bash
# Regenerates assets/data/demo/*.json - the sample content the site shows before
# Supabase is connected (and as a last-resort fallback). Builds a fresh local
# database from schema.sql and saves get_public_page() for every page.
#   supabase/tests/export-demo.sh
set -eo pipefail
cd "$(dirname "$0")/.."
PSQL=${PSQL:-"sudo -u postgres psql"}
DB=ccvc_demo
OUT=../assets/data/demo
mkdir -p "$OUT"
$PSQL -q -c "drop database if exists $DB" -c "create database $DB"
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f tests/supabase-stubs.sql 2>&1 | grep -v 'NOTICE: ' || true
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f schema.sql 2>&1 | grep -v 'NOTICE: ' || true
for slug in $($PSQL -d $DB -t -A -c "select slug from public.pages order by sort"); do
  $PSQL -d $DB -t -A -c "select (public.get_public_page('$slug') || '{\"mode\":\"demo\"}')::text" > "$OUT/$slug.json"
  echo "wrote assets/data/demo/$slug.json"
done
$PSQL -q -c "drop database $DB"
