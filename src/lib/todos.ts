import type { Results } from "@electric-sql/pglite";
import type { SyncShapeToTableResult } from "@electric-sql/pglite-sync";
import type { AppDb } from "./db";

export type TodoRecord = {
  id: string;
  title: string;
  completed: boolean;
  created_at: string;
  updated_at: string;
  is_pending: boolean;
  has_local_override: boolean;
};

type TodoMutationPayload = {
  id: string;
  title: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
};

type DeleteMutationPayload = {
  id: string;
  updatedAt: string;
};

type OutboxRow = {
  id: string;
  todo_id: string;
  kind: "upsert" | "delete";
  payload: TodoMutationPayload | DeleteMutationPayload;
};

let syncHandlePromise: Promise<SyncShapeToTableResult> | null = null;
let syncHandle: SyncShapeToTableResult | null = null;

const now = () => new Date().toISOString();

export const startRemoteSync = async (db: AppDb) => {
  if (syncHandle) {
    return syncHandle;
  }

  if (!syncHandlePromise) {
    syncHandlePromise = db.sync
      .syncShapeToTable({
        shape: {
          url: `${window.location.origin}/api/shape?table=app_todos`,
        },
        shapeKey: "todos-remote-shape",
        table: "todos_remote",
        primaryKey: ["id"],
        onError: (error) => {
          console.error("Electric shape sync error", error);
        },
      })
      .then((handle) => {
        syncHandle = handle;
        return handle;
      })
      .catch((error) => {
        syncHandlePromise = null;
        throw error;
      });
  }

  return syncHandlePromise;
};

export const stopRemoteSync = () => {
  syncHandle?.unsubscribe();
  syncHandle = null;
  syncHandlePromise = null;
};

export const createTodo = async (db: AppDb, title: string) => {
  const timestamp = now();
  const todo = {
    id: crypto.randomUUID(),
    title: title.trim(),
    completed: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  } satisfies TodoMutationPayload;

  await db.transaction(async (tx) => {
    await tx.query(
      `
        INSERT INTO todo_overrides (id, title, completed, created_at, updated_at, deleted)
        VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, FALSE)
        ON CONFLICT (id) DO UPDATE
        SET
          title = EXCLUDED.title,
          completed = EXCLUDED.completed,
          created_at = EXCLUDED.created_at,
          updated_at = EXCLUDED.updated_at,
          deleted = FALSE
      `,
      [todo.id, todo.title, todo.completed, todo.createdAt, todo.updatedAt],
    );

    await tx.query(
      `
        INSERT INTO todo_outbox (id, todo_id, kind, payload, created_at)
        VALUES ($1, $2, 'upsert', $3::json, $4::timestamptz)
      `,
      [crypto.randomUUID(), todo.id, JSON.stringify(todo), timestamp],
    );
  });
};

export const updateTodo = async (
  db: AppDb,
  todo: Pick<TodoRecord, "id" | "completed" | "created_at">,
  title: string,
) => {
  const payload = {
    id: todo.id,
    title: title.trim(),
    completed: todo.completed,
    createdAt: todo.created_at,
    updatedAt: now(),
  } satisfies TodoMutationPayload;

  await db.transaction(async (tx) => {
    await tx.query(
      `
        INSERT INTO todo_overrides (id, title, completed, created_at, updated_at, deleted)
        VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, FALSE)
        ON CONFLICT (id) DO UPDATE
        SET
          title = EXCLUDED.title,
          completed = EXCLUDED.completed,
          created_at = EXCLUDED.created_at,
          updated_at = EXCLUDED.updated_at,
          deleted = FALSE
      `,
      [payload.id, payload.title, payload.completed, payload.createdAt, payload.updatedAt],
    );

    await tx.query(
      `
        INSERT INTO todo_outbox (id, todo_id, kind, payload, created_at)
        VALUES ($1, $2, 'upsert', $3::json, $4::timestamptz)
      `,
      [crypto.randomUUID(), payload.id, JSON.stringify(payload), payload.updatedAt],
    );
  });
};

export const toggleTodo = async (db: AppDb, todo: TodoRecord) => {
  const payload = {
    id: todo.id,
    title: todo.title,
    completed: !todo.completed,
    createdAt: todo.created_at,
    updatedAt: now(),
  } satisfies TodoMutationPayload;

  await db.transaction(async (tx) => {
    await tx.query(
      `
        INSERT INTO todo_overrides (id, title, completed, created_at, updated_at, deleted)
        VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, FALSE)
        ON CONFLICT (id) DO UPDATE
        SET
          title = EXCLUDED.title,
          completed = EXCLUDED.completed,
          created_at = EXCLUDED.created_at,
          updated_at = EXCLUDED.updated_at,
          deleted = FALSE
      `,
      [payload.id, payload.title, payload.completed, payload.createdAt, payload.updatedAt],
    );

    await tx.query(
      `
        INSERT INTO todo_outbox (id, todo_id, kind, payload, created_at)
        VALUES ($1, $2, 'upsert', $3::json, $4::timestamptz)
      `,
      [crypto.randomUUID(), payload.id, JSON.stringify(payload), payload.updatedAt],
    );
  });
};

export const deleteTodo = async (db: AppDb, todo: TodoRecord) => {
  const deletedAt = now();
  const payload = {
    id: todo.id,
    updatedAt: deletedAt,
  } satisfies DeleteMutationPayload;

  await db.transaction(async (tx) => {
    await tx.query(
      `
        INSERT INTO todo_overrides (id, title, completed, created_at, updated_at, deleted)
        VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, TRUE)
        ON CONFLICT (id) DO UPDATE
        SET
          title = EXCLUDED.title,
          completed = EXCLUDED.completed,
          created_at = EXCLUDED.created_at,
          updated_at = EXCLUDED.updated_at,
          deleted = TRUE
      `,
      [todo.id, todo.title, todo.completed, todo.created_at, deletedAt],
    );

    await tx.query(
      `
        INSERT INTO todo_outbox (id, todo_id, kind, payload, created_at)
        VALUES ($1, $2, 'delete', $3::json, $4::timestamptz)
      `,
      [crypto.randomUUID(), todo.id, JSON.stringify(payload), deletedAt],
    );
  });
};

const fetchPendingMutations = async (db: AppDb) => {
  const result = await db.query<OutboxRow>(
    `
      SELECT id, todo_id, kind, payload
      FROM todo_outbox
      ORDER BY created_at ASC, id ASC
      LIMIT 50
    `,
  );

  return result.rows;
};

const forgetOutboxEntry = async (db: AppDb, entryId: string) => {
  await db.query("DELETE FROM todo_outbox WHERE id = $1", [entryId]);
};

const reconcileTodo = async (db: AppDb, todoId: string) => {
  await db.query(
    `
      DELETE FROM todo_overrides override
      WHERE override.id = $1
        AND NOT EXISTS (
          SELECT 1
          FROM todo_outbox queued
          WHERE queued.todo_id = override.id
        )
        AND (
          (
            override.deleted = TRUE
            AND NOT EXISTS (
              SELECT 1
              FROM todos_remote remote
              WHERE remote.id = override.id
            )
          )
          OR
          (
            override.deleted = FALSE
            AND EXISTS (
              SELECT 1
              FROM todos_remote remote
              WHERE remote.id = override.id
                AND remote.title = override.title
                AND remote.completed = override.completed
                AND remote.created_at = override.created_at
                AND remote.updated_at = override.updated_at
            )
          )
        )
    `,
    [todoId],
  );
};

export const reconcileOverrides = async (db: AppDb) => {
  const result = await db.query<{ id: string }>(
    `
      SELECT id
      FROM todo_overrides
    `,
  );

  for (const row of result.rows) {
    await reconcileTodo(db, row.id);
  }
};

let flushPromise: Promise<void> | null = null;

export const flushOutbox = async (db: AppDb) => {
  if (flushPromise) {
    return flushPromise;
  }

  flushPromise = (async () => {
    const queue = await fetchPendingMutations(db);

    for (const item of queue) {
      try {
        if (item.kind === "upsert") {
          const response = await fetch("/api/todos/upsert", {
            method: "POST",
            headers: {
              "content-type": "application/json",
            },
            body: JSON.stringify(item.payload),
          });

          if (response.status === 409) {
            await forgetOutboxEntry(db, item.id);
            await reconcileTodo(db, item.todo_id);
            continue;
          }

          if (!response.ok) {
            throw new Error(`Upsert failed with status ${response.status}`);
          }
        } else {
          const response = await fetch("/api/todos/delete", {
            method: "POST",
            headers: {
              "content-type": "application/json",
            },
            body: JSON.stringify(item.payload),
          });

          if (response.status === 409 || response.status === 204) {
            await forgetOutboxEntry(db, item.id);
            await reconcileTodo(db, item.todo_id);
            continue;
          }

          if (!response.ok) {
            throw new Error(`Delete failed with status ${response.status}`);
          }
        }

        await forgetOutboxEntry(db, item.id);
        await reconcileTodo(db, item.todo_id);
      } catch (error) {
        console.error("Outbox flush paused", error);
        break;
      }
    }

    await reconcileOverrides(db);
  })().finally(() => {
    flushPromise = null;
  });

  return flushPromise;
};

export const getPendingCount = (result: Results<{ pending: number }> | undefined) =>
  result?.rows[0]?.pending ?? 0;
