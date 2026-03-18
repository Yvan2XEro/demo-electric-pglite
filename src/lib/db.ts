import { PGlite, type PGliteInterfaceExtensions } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import {
  PGliteProvider as BasePGliteProvider,
  usePGlite as useBasePGlite,
} from "@electric-sql/pglite-react";
import { electricSync } from "@electric-sql/pglite-sync";

const LOCAL_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS todos_remote (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    completed BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
  );

  CREATE TABLE IF NOT EXISTS todo_overrides (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    completed BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE
  );

  CREATE TABLE IF NOT EXISTS todo_outbox (
    id TEXT PRIMARY KEY,
    todo_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('upsert', 'delete')),
    payload JSON NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS todo_outbox_created_at_idx
    ON todo_outbox (created_at ASC);

  CREATE INDEX IF NOT EXISTS todo_outbox_todo_id_idx
    ON todo_outbox (todo_id);

  CREATE OR REPLACE VIEW todos_effective AS
  SELECT
    COALESCE(override.id, remote.id) AS id,
    COALESCE(override.title, remote.title) AS title,
    COALESCE(override.completed, remote.completed) AS completed,
    COALESCE(override.created_at, remote.created_at) AS created_at,
    COALESCE(override.updated_at, remote.updated_at) AS updated_at,
    EXISTS(
      SELECT 1
      FROM todo_outbox queued
      WHERE queued.todo_id = COALESCE(override.id, remote.id)
    ) AS is_pending,
    override.id IS NOT NULL AS has_local_override
  FROM todos_remote remote
  FULL OUTER JOIN todo_overrides override
    ON override.id = remote.id
  WHERE COALESCE(override.deleted, FALSE) = FALSE;
`;

export type AppDb = PGlite &
  PGliteInterfaceExtensions<{
    live: typeof live;
    sync: ReturnType<typeof electricSync>;
  }>;

export const PGliteProvider = BasePGliteProvider;
export const usePGlite = () => useBasePGlite() as AppDb;

let databasePromise: Promise<AppDb> | null = null;

export const getDb = async () => {
  if (!databasePromise) {
    databasePromise = PGlite.create("idb://demo-electric-sql", {
      extensions: {
        live,
        sync: electricSync(),
      },
    }).then(async (db) => {
      await db.exec(LOCAL_SCHEMA_SQL);
      await db.sync.initMetadataTables();
      return db;
    });
  }

  return databasePromise;
};
