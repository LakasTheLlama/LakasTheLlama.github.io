#!/usr/bin/env bash
# Runs schema.sql against a throw-away local Postgres database (with small
# stand-ins for Supabase's auth/storage), then runs the security tests.
#
#   supabase/tests/run.sh                                  # local postgres via sudo
#   PSQL="psql -h localhost -U me" supabase/tests/run.sh   # any other connection
#
# Needs Postgres 15+ running locally. Never point this at your real Supabase project.
set -eo pipefail
cd "$(dirname "$0")/.."
PSQL=${PSQL:-"sudo -u postgres psql"}
DB=ccvc_test
quiet() { grep -v 'NOTICE: ' || true; }   # hide "already exists, skipping" chatter

$PSQL -q -c "drop database if exists $DB" -c "create database $DB"
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f tests/supabase-stubs.sql 2>&1 | quiet
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f schema.sql 2>&1 | quiet
echo "schema.sql applied; applying again to check it is safe to re-run..."
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f schema.sql 2>&1 | quiet
$PSQL -v ON_ERROR_STOP=1 -q -t -A -d $DB -f tests/rls-test.sql 2>&1 \
  | sed -e "s/^psql:[^ ]* NOTICE:  /  /" -e "/^$/d"
