-- 0009b HOTFIX (run in Supabase SQL Editor if you already applied 0009):
-- site_settings has no created_at column, so the 0009 actor trigger failed
-- on UPDATE ("record new has no field created_at") — which broke admin
-- homepage-video updates. This adds the column and replaces the function
-- with a guarded version. Idempotent; safe to run even on a fresh DB.
--
-- Fresh installs don't need this file: 0009_audit_concurrenccy_privacy.sql
-- already includes both fixes (setup.sql mirrors them plus this hotfix).

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.set_row_actor_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := COALESCE(NEW.created_by, (SELECT auth.uid()));
    NEW.updated_by := COALESCE(NEW.updated_by, (SELECT auth.uid()));
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME <> 'site_settings' THEN
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.created_by := OLD.created_by;
  NEW.updated_at := now();
  NEW.updated_by := COALESCE((SELECT auth.uid()), OLD.updated_by);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_row_actor_timestamps() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_row_actor_timestamps() TO service_role;
