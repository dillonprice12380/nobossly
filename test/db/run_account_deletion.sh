#!/usr/bin/env bash
# Tests migrations/2026-12-24_account_deletion_cleanup.sql on a throwaway local
# Postgres. Skips cleanly where Postgres is not installed.
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
if [ -z "$BIN" ] || [ ! -x "$BIN/initdb" ]; then echo "Postgres not installed, skipping account deletion tests."; exit 0; fi
DIR=$(mktemp -d /var/tmp/nobossly-del.XXXXXX)
if [ "$(id -u)" = "0" ]; then chown postgres "$DIR"; fi
as() { if [ "$(id -u)" = "0" ]; then su postgres -c "$1"; else bash -c "$1"; fi; }
as "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null && $BIN/pg_ctl -D $DIR/data -o '-p 5498 -k $DIR -c listen_addresses=' -l $DIR/log start >/dev/null"
trap 'as "$BIN/pg_ctl -D $DIR/data stop -m immediate >/dev/null" || true; rm -rf "$DIR"' EXIT
P="psql -h $DIR -p 5498 -U postgres -d postgres -q -t -A -v ON_ERROR_STOP=1"
$P <<'SQL'
create role anon; create role authenticated; create role service_role; create role dashboard_admin;
create schema auth; create schema vault; create schema storage;
create table auth.users (id uuid primary key);
grant usage on schema auth to dashboard_admin;
grant select, delete on auth.users to dashboard_admin;
create table profiles (id uuid primary key references auth.users (id) on delete cascade, delete_requested_at timestamptz);
create table guides (author_id uuid references profiles (id));
create table vault.secrets (id uuid primary key default gen_random_uuid());
create table storage.objects (name text);
create table channel_connections (user_id uuid references profiles (id) on delete cascade, secret_id uuid);
create table payment_connections (like channel_connections);
create table data_connections (like channel_connections);
create table bank_connections (like channel_connections);
alter table payment_connections add foreign key (user_id) references profiles (id) on delete cascade;
alter table data_connections add foreign key (user_id) references profiles (id) on delete cascade;
alter table bank_connections add foreign key (user_id) references profiles (id) on delete cascade;
SQL
for i in 1 2; do PGOPTIONS='-c client_min_messages=warning' $P < migrations/2026-12-24_account_deletion_cleanup.sql; done   # re-runnable
echo "account deletion:"
OUT=$($P < test/db/account_deletion.sql 2>&1) || { echo "$OUT"; exit 1; }
echo "$OUT"
if echo "$OUT" | grep -q '✗'; then echo; echo "Some checks failed"; exit 1; fi
echo; echo "All good"
