-- Idempotent setup template for the non-superuser runtime database role.
-- Run this using the direct owner connection (DATABASE_URL_UNPOOLED) AFTER
-- applying migrations 0000–0010, then point runtime DATABASE_URL at this role.
-- Keep DATABASE_URL_UNPOOLED on the table-owner role strictly for db:migrate
-- and db:encrypt-figures.
--
-- Replace 'CHANGE_ME_STRONG_PASSWORD' via your secret manager before running.

DO $$
DECLARE
  v_password text := 'CHANGE_ME_STRONG_PASSWORD';
BEGIN
  IF v_password = 'CHANGE_ME_STRONG_PASSWORD' THEN
    RAISE EXCEPTION 'Replace CHANGE_ME_STRONG_PASSWORD before running setup-rls-role.sql';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'budget_tracker_app') THEN
    EXECUTE format(
      'CREATE ROLE budget_tracker_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L',
      v_password
    );
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO budget_tracker_app;

-- Includes pre-auth tables (users, sessions, rate_limits) and all 7 RLS-protected
-- tenant tables (user_settings, accounts, categories, transactions,
-- recurring_commitments, income_sources, sync_operations).
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO budget_tracker_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO budget_tracker_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO budget_tracker_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO budget_tracker_app;
