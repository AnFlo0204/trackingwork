-- 1. Global shared app configuration table (e.g., Admin-synced global 3D coach asset)
CREATE TABLE IF NOT EXISTS public.app_config (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'app_config'
      AND policyname = 'app_config_read_authenticated'
  ) THEN
    CREATE POLICY app_config_read_authenticated
      ON public.app_config
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;

-- Seed default global_3d_coach row (non-destructive)
INSERT INTO public.app_config (key, value)
VALUES (
  'global_3d_coach',
  '{"glb_url": null, "version_timestamp": null, "model_scale": 1.0, "model_y_offset": 0.0, "storage_path": null}'::jsonb
)
ON CONFLICT (key) DO NOTHING;

-- 2. Add voice gender preference to private health_profiles
ALTER TABLE public.health_profiles
  ADD COLUMN IF NOT EXISTS coach_voice_gender text NOT NULL DEFAULT 'female';

-- 3. Public-read storage bucket for Admin-managed global 3D .glb assets (up to 25MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('global-assets', 'global-assets', true, 26214400)
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = 26214400;

-- 4. Private storage bucket for per-user custom coach voice .mp3/.m4a files (up to 3MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('health-audio', 'health-audio', false, 3145728)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 3145728;

-- Public read policy on global-assets objects (writes only via server-verified admin signed upload / service_role)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'global_assets_public_read'
  ) THEN
    CREATE POLICY global_assets_public_read
      ON storage.objects
      FOR SELECT
      TO public
      USING (bucket_id = 'global-assets');
  END IF;
END $$;
