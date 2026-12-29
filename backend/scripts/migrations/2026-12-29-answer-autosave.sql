-- ===========================================================================
-- Migration 2026-12-29 — per-question answer saving
--
-- Upgrades a database created by the previous setup.sql, without touching the
-- data in it. Run it with:
--
--     cd backend && npm run db:migrate
--
-- It is idempotent: every statement checks before it changes anything, so
-- running it twice (or on a database that already has these columns) is safe.
-- The runner (scripts/migrate.js) applies it inside a single transaction and
-- records it in schema_migrations.
-- ===========================================================================

-- Fail loudly, and early, if this database has no schema yet.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'responses'
  ) THEN
    RAISE EXCEPTION
      'Table "responses" not found in this database. Create the schema first with "npm run db:setup", then run this migration.';
  END IF;
END;
$$;


-- ---------------------------------------------------------------------------
-- A response row is now written as the candidate selects an answer, so it
-- needs two things the old schema did not carry:
--   marked_for_review  the candidate's flag, restored with the answer on resume
--   updated_at         when the answer was last saved
-- ---------------------------------------------------------------------------
ALTER TABLE responses ADD COLUMN IF NOT EXISTS marked_for_review BOOLEAN     NOT NULL DEFAULT FALSE;
ALTER TABLE responses ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Saving and restoring answers looks rows up by question as well as by attempt.
CREATE INDEX IF NOT EXISTS idx_responses_question ON responses(question_id);


SELECT 'Migration 2026-12-29 applied: per-question answer saving.' AS status;
