-- ============================================
-- 083: a resolved flag is archived, not deleted
-- ============================================
--
-- Owner, 2026-12-30: when a flagged question is fixed, "archive them". Until
-- now Unflag and Remove Q deleted the flags, so there was no record of what had
-- been wrong with the bank or how often, and a question flagged again after its
-- fix looked brand new.
--
-- WHY A SECOND TABLE and not a resolved_at column on question_feedback: that
-- table holds one row per person per question (026), so the same person
-- flagging the question again would overwrite the archived row, and
-- question_health would go on counting a resolved flag as a live one.
--
-- NO IDENTITY IS KEPT. voter_id and player_name are dropped on the way in: the
-- archive is about the question, and a row naming a person would outlive
-- delete_my_account (035), which clears question_feedback by voter.
--
-- NO FOREIGN KEY to questions, for the reason 033 and 052 record: a historical
-- record that cascades is a historical record that gets deleted.

CREATE TABLE IF NOT EXISTS flag_archive (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  question_id        uuid NOT NULL,
  question_text      text,
  correct_answer     text,
  acceptable_answers text,
  flag_reason        text,
  flag_note          text,
  flagged_at         timestamptz,
  resolution         text NOT NULL CHECK (resolution IN ('fixed', 'removed', 'unflagged')),
  resolved_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flag_archive_question ON flag_archive (question_id);

-- Supabase grants every new table to anon and authenticated by default, and a
-- GRANT never takes anything away (063 found that out live).
REVOKE ALL ON flag_archive FROM anon, authenticated;
GRANT SELECT ON flag_archive TO authenticated;
ALTER TABLE flag_archive ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies
                  WHERE schemaname = 'public' AND tablename = 'flag_archive' AND cmd = 'SELECT') THEN
    CREATE POLICY "Flag archive: admins read" ON flag_archive FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM profiles
                      WHERE profiles.user_id = auth.uid()
                        AND profiles.is_admin IS TRUE));
  END IF;
END $$;

-- Moves a question's flags into the archive and says how many. NULL means the
-- caller is not an admin, which is a different answer from 0 (none left to
-- move, for instance because another tab got there first). Thumbs are ratings
-- rather than reports and are left alone.
CREATE OR REPLACE FUNCTION op_admin_archive_flags(p_question_id uuid, p_resolution text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  moved integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM profiles
     WHERE profiles.user_id = auth.uid()
       AND profiles.is_admin IS TRUE
  ) THEN
    RETURN NULL;
  END IF;

  -- One statement, so a flag is never deleted without being kept.
  WITH gone AS (
    DELETE FROM question_feedback
     WHERE question_id = p_question_id AND feedback_type = 'flag'
    RETURNING question_id, flag_reason, flag_note, COALESCE(updated_at, created_at) AS flagged_at
  )
  INSERT INTO flag_archive (question_id, question_text, correct_answer, acceptable_answers,
                            flag_reason, flag_note, flagged_at, resolution)
  SELECT g.question_id, q.question, q.correct_answer, q.acceptable_answers::text,
         g.flag_reason, g.flag_note, g.flagged_at, p_resolution
    FROM gone g
    LEFT JOIN questions q ON q.id = g.question_id;

  GET DIAGNOSTICS moved = ROW_COUNT;
  RETURN moved;
END;
$$;

REVOKE ALL ON FUNCTION op_admin_archive_flags(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION op_admin_archive_flags(uuid, text) TO authenticated;

-- Two more reasons a player can pick. 020 declares the list as a CHECK whose
-- live name is not known, so it is found by what it says rather than by name.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.question_feedback'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%flag_reason%'
       AND pg_get_constraintdef(oid) LIKE '%wrong_answer%'
  LOOP
    EXECUTE format('ALTER TABLE question_feedback DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE question_feedback ADD CONSTRAINT question_feedback_flag_reason_known
    CHECK (flag_reason IS NULL OR flag_reason IN
      ('wrong_answer', 'ambiguous', 'offensive', 'alternate_answer',
       'too_obscure', 'outdated', 'other'));
END $$;

-- Verification: every row must read ok.
SELECT 'archive_table' AS rule,
       CASE WHEN to_regclass('public.flag_archive') IS NOT NULL
            THEN 'ok' ELSE 'FAIL no archive table' END AS verdict
UNION ALL
SELECT 'archive_function',
       CASE WHEN EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'op_admin_archive_flags'
                            AND prosecdef AND prosrc LIKE '%INSERT INTO flag_archive%')
            THEN 'ok' ELSE 'FAIL flags cannot be archived' END
UNION ALL
SELECT 'admins_may_call_it',
       CASE WHEN has_function_privilege('authenticated', 'op_admin_archive_flags(uuid, text)', 'EXECUTE')
             AND NOT has_function_privilege('anon', 'op_admin_archive_flags(uuid, text)', 'EXECUTE')
            THEN 'ok' ELSE 'FAIL wrong people can call it' END
UNION ALL
SELECT 'nobody_writes_the_archive_directly',
       CASE WHEN NOT has_table_privilege('anon', 'flag_archive', 'SELECT')
             AND NOT has_table_privilege('authenticated', 'flag_archive', 'INSERT')
             AND NOT has_table_privilege('authenticated', 'flag_archive', 'UPDATE')
             AND NOT has_table_privilege('authenticated', 'flag_archive', 'DELETE')
            THEN 'ok' ELSE 'FAIL the archive is open' END
UNION ALL
SELECT 'new_reasons',
       CASE WHEN (SELECT count(*) FROM pg_constraint
                   WHERE conrelid = 'public.question_feedback'::regclass AND contype = 'c'
                     AND pg_get_constraintdef(oid) LIKE '%flag_reason%'
                     AND pg_get_constraintdef(oid) LIKE '%wrong_answer%') = 1
             AND EXISTS (SELECT 1 FROM pg_constraint
                   WHERE conrelid = 'public.question_feedback'::regclass
                     AND pg_get_constraintdef(oid) LIKE '%too_obscure%'
                     AND pg_get_constraintdef(oid) LIKE '%outdated%')
            THEN 'ok' ELSE 'FAIL the new reasons are refused' END;
