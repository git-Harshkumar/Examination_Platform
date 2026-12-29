-- ===========================================================================
-- Migration 2026-12-29 — marking scheme (negative marking, question shuffle)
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

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'exams'
  ) THEN
    RAISE EXCEPTION
      'Table "exams" not found in this database. Create the schema first with "npm run db:setup", then run this migration.';
  END IF;
END;
$$;


-- ---------------------------------------------------------------------------
-- 1. Marking scheme on exams
--      negative_marks     marks deducted for each wrong answer (0 = none)
--      shuffle_questions  serve the paper in a per-candidate shuffled order
-- ---------------------------------------------------------------------------
ALTER TABLE exams ADD COLUMN IF NOT EXISTS negative_marks    INT     NOT NULL DEFAULT 0;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS shuffle_questions BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exams_negative_marks_check'
  ) THEN
    ALTER TABLE exams
      ADD CONSTRAINT exams_negative_marks_check CHECK (negative_marks >= 0);
  END IF;
END;
$$;


-- ---------------------------------------------------------------------------
-- 2. Scoring now applies negative marking.
--    Replaces the old trigger function; the trigger itself is unchanged.
--    An unanswered question never loses marks; a wrong answer loses
--    exams.negative_marks.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_fn_sync_result_score()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_score       INT;
  v_total_marks INT;
  v_negative    INT;
BEGIN
  SELECT COALESCE(e.negative_marks, 0)
    INTO v_negative
    FROM results res
    JOIN exams   e ON e.id = res.exam_id
   WHERE res.id = NEW.result_id;

  SELECT COALESCE(SUM(CASE WHEN r.is_correct THEN q.marks ELSE 0 END), 0)
         - COALESCE(v_negative, 0) * COUNT(*) FILTER (
             WHERE r.selected_option_id IS NOT NULL AND r.is_correct = FALSE
           )
    INTO v_score
    FROM responses r
    JOIN questions q ON q.id = r.question_id
   WHERE r.result_id = NEW.result_id;

  SELECT COALESCE(SUM(q.marks), 0)
    INTO v_total_marks
    FROM results  res
    JOIN questions q ON q.exam_id = res.exam_id
   WHERE res.id = NEW.result_id;

  UPDATE results
     SET score       = v_score,
         total_marks = v_total_marks
   WHERE id = NEW.result_id;

  RETURN NEW;
END;
$$;


-- ---------------------------------------------------------------------------
-- 3. Re-derive stored scores once with the new formula.
--    Existing papers have negative_marks = 0, so their scores do not move;
--    this only makes sure no stored result is left stale.
-- ---------------------------------------------------------------------------
UPDATE results r
   SET total_marks = (
         SELECT COALESCE(SUM(q.marks), 0)
           FROM questions q
          WHERE q.exam_id = r.exam_id
       ),
       score = (
         SELECT COALESCE(SUM(CASE WHEN resp.is_correct THEN q.marks ELSE 0 END), 0)
                - COALESCE(e.negative_marks, 0) * COUNT(*) FILTER (
                    WHERE resp.selected_option_id IS NOT NULL AND resp.is_correct = FALSE
                  )
           FROM responses resp
           JOIN questions q ON q.id = resp.question_id
          WHERE resp.result_id = r.id
       )
  FROM exams e
 WHERE e.id = r.exam_id;


SELECT 'Migration 2026-12-29 applied: negative marking and question shuffle.' AS status;
