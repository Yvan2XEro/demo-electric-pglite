export const REMOTE_TODOS_TABLE = "app_todos";

export const TODOS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${REMOTE_TODOS_TABLE} (
    id TEXT PRIMARY KEY
  );

  DO $$
  BEGIN
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_name = '${REMOTE_TODOS_TABLE}'
        AND column_name = 'id'
        AND data_type <> 'text'
    ) THEN
      ALTER TABLE ${REMOTE_TODOS_TABLE}
        ALTER COLUMN id DROP IDENTITY IF EXISTS;

      ALTER TABLE ${REMOTE_TODOS_TABLE}
        ALTER COLUMN id DROP DEFAULT;

      ALTER TABLE ${REMOTE_TODOS_TABLE}
        ALTER COLUMN id TYPE TEXT USING id::text;
    END IF;
  END
  $$;

  ALTER TABLE ${REMOTE_TODOS_TABLE}
    ADD COLUMN IF NOT EXISTS title TEXT,
    ADD COLUMN IF NOT EXISTS completed BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

  UPDATE ${REMOTE_TODOS_TABLE}
  SET title = 'Untitled'
  WHERE title IS NULL OR char_length(btrim(title)) = 0;

  ALTER TABLE ${REMOTE_TODOS_TABLE}
    ALTER COLUMN title SET NOT NULL;

  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = '${REMOTE_TODOS_TABLE}_title_length_check'
    ) THEN
      ALTER TABLE ${REMOTE_TODOS_TABLE}
      ADD CONSTRAINT ${REMOTE_TODOS_TABLE}_title_length_check
      CHECK (char_length(btrim(title)) > 0 AND char_length(title) <= 280);
    END IF;
  END
  $$;

  CREATE INDEX IF NOT EXISTS ${REMOTE_TODOS_TABLE}_updated_at_idx
    ON ${REMOTE_TODOS_TABLE} (updated_at DESC);
`;
