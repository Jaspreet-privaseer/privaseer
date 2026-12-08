-- Fix burner_emails column name mismatch
-- Move data from legacy "email" column to "email_address" and drop old column

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'burner_emails' AND column_name = 'email'
  ) THEN
    UPDATE burner_emails
    SET email_address = email
    WHERE email_address IS NULL AND email IS NOT NULL;
  END IF;
END $$;

ALTER TABLE burner_emails DROP COLUMN IF EXISTS email;
