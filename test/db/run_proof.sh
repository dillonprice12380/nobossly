#!/usr/bin/env bash
# Row-level-security tests for migrations/2026-12-03_proof_workspace.sql
# against a throwaway local Postgres: the stub schema, the migration, then
# test/db/proof_workspace.sql. Skips cleanly where Postgres is not installed.
#
#   npm run test:db
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
if [ -z "$BIN" ] || [ ! -x "$BIN/initdb" ]; then echo "Postgres not installed, skipping database tests."; exit 0; fi
DIR=$(mktemp -d /var/tmp/nobossly-proof.XXXXXX)
if [ "$(id -u)" = "0" ]; then chown postgres "$DIR"; fi
as() { if [ "$(id -u)" = "0" ]; then su postgres -c "$1"; else bash -c "$1"; fi; }
cp test/db/stub.sql test/db/proof_workspace.sql migrations/2026-12-03_proof_workspace.sql migrations/2026-12-13_income_kind.sql migrations/2026-12-11_path_tabs.sql migrations/2026-12-22_work_and_kits.sql test/db/work_and_kits.sql "$DIR"/ && chmod 644 "$DIR"/*.sql
as "$BIN/initdb -D $DIR/data -A trust >/dev/null && $BIN/pg_ctl -D $DIR/data -o '-p 5499 -k $DIR -c listen_addresses=' -l $DIR/log start >/dev/null"
trap 'as "$BIN/pg_ctl -D $DIR/data stop -m immediate >/dev/null" || true; rm -rf "$DIR"' EXIT
P="psql -h $DIR -p 5499 -U postgres -q -t -v ON_ERROR_STOP=1"
createdb -h "$DIR" -p 5499 -U postgres t
$P -d t -f "$DIR/stub.sql" >/dev/null
$P -d t -c 'create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions;' >/dev/null
PGOPTIONS='-c client_min_messages=warning' $P -d t -f "$DIR/2026-12-03_proof_workspace.sql" >/dev/null
PGOPTIONS='-c client_min_messages=warning' $P -d t -f "$DIR/2026-12-03_proof_workspace.sql" >/dev/null   # re-runnable
for i in 1 2; do PGOPTIONS='-c client_min_messages=warning' $P -d t -f "$DIR/2026-12-13_income_kind.sql" >/dev/null; done
for i in 1 2; do for f in 2026-12-11_path_tabs 2026-12-22_work_and_kits; do PGOPTIONS='-c client_min_messages=warning' $P -d t -f "$DIR/$f.sql" >/dev/null; done; done
echo "proof_workspace, work and kits:"
OUT=$( (sed '/^select case when ok/,$d' "$DIR/proof_workspace.sql"; cat "$DIR/work_and_kits.sql") | $P -d t 2>&1 | grep -E '✓|✗|\||ERROR' || true)
echo "$OUT" | grep -E '✓|✗|ERROR' || true
FAILED=$(echo "$OUT" | grep -E '^\s*[0-9]+ \|' | awk -F'|' '{gsub(/ /,"",$1); print $1}')
if [ "${FAILED:-1}" != "0" ]; then echo; echo "${FAILED:-?} failed"; exit 1; fi
echo; echo "All good"
