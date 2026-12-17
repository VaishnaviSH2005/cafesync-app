#!/bin/sh
# Runs once, when the database volume is first created.
set -eu
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
  -v admin_pw="$CAFEOS_ADMIN_PASSWORD" -v app_pw="$CAFEOS_APP_PASSWORD" <<'SQL'
CREATE ROLE cafeos_admin WITH LOGIN BYPASSRLS CREATEDB NOSUPERUSER PASSWORD :'admin_pw';
CREATE ROLE cafeos_app WITH LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB PASSWORD :'app_pw';
CREATE DATABASE cafeos OWNER cafeos_admin;
GRANT CONNECT ON DATABASE cafeos TO cafeos_app;
SQL
