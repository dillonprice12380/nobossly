#!/usr/bin/env bash
# Tests migrations/2026-12-24_lead_links.sql and 2026-12-24_hide_unconfirmed_leads.sql on a throwaway local Postgres.
# Skips cleanly where Postgres is not installed.
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
if [ -z "$BIN" ] || [ ! -x "$BIN/initdb" ]; then echo "Postgres not installed, skipping lead link tests."; exit 0; fi
DIR=$(mktemp -d /var/tmp/nobossly-leads.XXXXXX)
if [ "$(id -u)" = "0" ]; then chown postgres "$DIR"; fi
as() { if [ "$(id -u)" = "0" ]; then su postgres -c "$1"; else bash -c "$1"; fi; }
as "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $DIR/data -o '-p 5497 -k $DIR -c listen_addresses=' -l $DIR/log start >/dev/null"
trap 'as "$BIN/pg_ctl -D $DIR/data stop -m immediate >/dev/null" || true; rm -rf "$DIR"' EXIT
P="psql -h $DIR -p 5497 -U postgres -d postgres -q -t -A -v ON_ERROR_STOP=1"
export PGOPTIONS='-c client_min_messages=warning'
$P < test/db/stub.sql >/dev/null
$P -c 'create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions;' >/dev/null
for m in 2026-12-03_proof_workspace 2026-12-04_channels; do $P < migrations/$m.sql >/dev/null; done
for i in 1 2; do for m in lead_links hide_unconfirmed_leads; do $P < migrations/2026-12-24_$m.sql >/dev/null; done; done   # re-runnable
echo "lead links:"
OUT=$($P < test/db/lead_links.sql 2>&1) || { echo "$OUT"; exit 1; }
echo "$OUT" | grep -E '✓|✗'
if echo "$OUT" | grep -q '✗'; then echo; echo "Some checks failed"; exit 1; fi
echo; echo "All good"
