-- ============================================================================
-- RunQue / Auto Queue TikTok Live Studio — Multi-Tenant Schema (AQT_ prefix)
-- Safe to run on shared Supabase project: https://jbvsfvhrmsbyhnfqlbfr.supabase.co
-- ============================================================================

-- 1. Streamer Profiles (1 row per TikToker user in auth.users)
CREATE TABLE IF NOT EXISTS public."AQT_profiles" (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT '',
  display_name text NOT NULL DEFAULT '',
  slug text UNIQUE NOT NULL,
  overlay_key text UNIQUE NOT NULL,
  tiktok_username text NOT NULL DEFAULT '',
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro', 'vip')),
  is_active boolean NOT NULL DEFAULT true,
  expire_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_aqt_profiles_slug
  ON public."AQT_profiles" (slug);

CREATE INDEX IF NOT EXISTS idx_aqt_profiles_overlay_key
  ON public."AQT_profiles" (overlay_key);

-- 2. Per-Tenant Live State Snapshot (Queue, Packages, Payment Settings, Overlays, FivePoint9)
CREATE TABLE IF NOT EXISTS public."AQT_tenant_states" (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  queue_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  overlays_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  tik59_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Queue History Log (Audit trail per TikToker)
CREATE TABLE IF NOT EXISTS public."AQT_queue_history" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'tiktok',
  unique_id text NOT NULL,
  nickname text NOT NULL DEFAULT '',
  gift_or_package text NOT NULL DEFAULT '',
  repeat_count integer NOT NULL DEFAULT 1,
  amount_baht numeric(10, 2) NOT NULL DEFAULT 0,
  total_coins integer NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'finished',
  finished_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_aqt_queue_history_user_finished
  ON public."AQT_queue_history" (user_id, finished_at DESC);

-- 4. Transfer Slips Log (Audit trail per TikToker)
CREATE TABLE IF NOT EXISTS public."AQT_slips" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  unique_id text NOT NULL,
  package_name text NOT NULL DEFAULT '',
  amount_baht numeric(10, 2) NOT NULL DEFAULT 0,
  trans_ref text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  verify_message text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_aqt_slips_user_status
  ON public."AQT_slips" (user_id, status, created_at DESC);

-- ============================================================================
-- Row Level Security (RLS) & Role Grants
-- ============================================================================
ALTER TABLE public."AQT_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AQT_tenant_states" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AQT_queue_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AQT_slips" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public."AQT_profiles" FROM anon;
REVOKE ALL ON public."AQT_tenant_states" FROM anon;
REVOKE ALL ON public."AQT_queue_history" FROM anon;
REVOKE ALL ON public."AQT_slips" FROM anon;

GRANT SELECT, INSERT, UPDATE ON public."AQT_profiles" TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public."AQT_tenant_states" TO authenticated;
GRANT SELECT, INSERT ON public."AQT_queue_history" TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public."AQT_slips" TO authenticated;

-- AQT_profiles policies
DROP POLICY IF EXISTS "aqt_profiles_select_own" ON public."AQT_profiles";
CREATE POLICY "aqt_profiles_select_own"
  ON public."AQT_profiles" FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "aqt_profiles_insert_own" ON public."AQT_profiles";
CREATE POLICY "aqt_profiles_insert_own"
  ON public."AQT_profiles" FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "aqt_profiles_update_own" ON public."AQT_profiles";
CREATE POLICY "aqt_profiles_update_own"
  ON public."AQT_profiles" FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- AQT_tenant_states policies
DROP POLICY IF EXISTS "aqt_tenant_states_select_own" ON public."AQT_tenant_states";
CREATE POLICY "aqt_tenant_states_select_own"
  ON public."AQT_tenant_states" FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "aqt_tenant_states_insert_own" ON public."AQT_tenant_states";
CREATE POLICY "aqt_tenant_states_insert_own"
  ON public."AQT_tenant_states" FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "aqt_tenant_states_update_own" ON public."AQT_tenant_states";
CREATE POLICY "aqt_tenant_states_update_own"
  ON public."AQT_tenant_states" FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- AQT_queue_history policies
DROP POLICY IF EXISTS "aqt_queue_history_select_own" ON public."AQT_queue_history";
CREATE POLICY "aqt_queue_history_select_own"
  ON public."AQT_queue_history" FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "aqt_queue_history_insert_own" ON public."AQT_queue_history";
CREATE POLICY "aqt_queue_history_insert_own"
  ON public."AQT_queue_history" FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

-- AQT_slips policies
DROP POLICY IF EXISTS "aqt_slips_select_own" ON public."AQT_slips";
CREATE POLICY "aqt_slips_select_own"
  ON public."AQT_slips" FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "aqt_slips_insert_own" ON public."AQT_slips";
CREATE POLICY "aqt_slips_insert_own"
  ON public."AQT_slips" FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "aqt_slips_update_own" ON public."AQT_slips";
CREATE POLICY "aqt_slips_update_own"
  ON public."AQT_slips" FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
