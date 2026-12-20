-- Security Hardening Migration (SEC-01, SEC-02, SEC-04)
-- DO NOT RUN AUTOMATICALLY. Review, back up, and test in a staging Supabase project first.

-- 1. Enable pgcrypto for salted bcrypt password hashing (SEC-04)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Add password_hash column and backfill from existing plaintext passwords
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS password_hash text;

UPDATE public.events
SET password_hash = crypt(password, gen_salt('bf', 10))
WHERE password_hash IS NULL
  AND password IS NOT NULL
  AND length(password) > 0;

-- 3. Server-side password verification RPC (never returns password_hash to client)
CREATE OR REPLACE FUNCTION public.verify_event_password(ev_id text, candidate text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events
    WHERE id = upper(trim(ev_id))
      AND password_hash IS NOT NULL
      AND password_hash = crypt(candidate, password_hash)
  );
$$;

REVOKE ALL ON FUNCTION public.verify_event_password(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_event_password(text, text) TO authenticated;

-- 4. Once frontend/backend services are switched to verify_event_password RPC:
--    Drop the plaintext password column so secrets are never readable via SELECT.
-- ALTER TABLE public.events DROP COLUMN IF EXISTS password;

-- 5. Ensure RLS is enabled on all tables (SEC-01) and apply rls_policies.sql (SEC-02).
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
