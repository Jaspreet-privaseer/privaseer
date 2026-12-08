-- Objects that exist on the live database but were never added by a migration.
-- Safe to run against live: every statement is a no-op there.

-- generate-burner-email writes these columns
ALTER TABLE public.burner_emails ADD COLUMN IF NOT EXISTS domain text NOT NULL DEFAULT '';
ALTER TABLE public.burner_emails ALTER COLUMN domain DROP DEFAULT;
ALTER TABLE public.burner_emails ADD COLUMN IF NOT EXISTS url text;
ALTER TABLE public.burner_emails ADD COLUMN IF NOT EXISTS label text;
ALTER TABLE public.burner_emails ADD COLUMN IF NOT EXISTS times_used integer DEFAULT 0;
ALTER TABLE public.burner_emails ADD COLUMN IF NOT EXISTS last_used_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_burner_emails_real_email ON public.burner_emails (real_email);
CREATE INDEX IF NOT EXISTS idx_user_feedback_domain ON public.user_feedback (domain);

-- Read by the keep-supabase-alive workflow
CREATE TABLE IF NOT EXISTS public.keepalive (
  id integer PRIMARY KEY,
  last_ping timestamptz DEFAULT now()
);

ALTER TABLE public.keepalive ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'keepalive' AND policyname = 'Allow anon read keepalive'
  ) THEN
    CREATE POLICY "Allow anon read keepalive" ON public.keepalive FOR SELECT USING (true);
  END IF;
END $$;

INSERT INTO public.keepalive (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
