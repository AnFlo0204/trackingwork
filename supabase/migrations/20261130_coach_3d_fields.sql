-- Add private 3D AI Coach customization & phrase dictionary fields to health_profiles
ALTER TABLE public.health_profiles
  ADD COLUMN IF NOT EXISTS coach_phrases jsonb,
  ADD COLUMN IF NOT EXISTS coach_appearance jsonb,
  ADD COLUMN IF NOT EXISTS custom_coach_glb_url text,
  ADD COLUMN IF NOT EXISTS custom_coach_glb_path text;

-- Private storage bucket for optional custom .glb coach uploads
INSERT INTO storage.buckets (id, name, public)
VALUES ('coach-models', 'coach-models', false)
ON CONFLICT (id) DO UPDATE SET public = false;
