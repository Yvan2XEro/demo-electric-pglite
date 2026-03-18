import express from "express";
import { Readable } from "node:stream";
import { z } from "zod";
import { config } from "./config.js";
import { pool, ensureServerSchema } from "./db.js";
import { REMOTE_TODOS_TABLE } from "./schema.js";

const app = express();

app.use(express.json());

const upsertTodoSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(280),
  completed: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

const deleteTodoSchema = z.object({
  id: z.string().uuid(),
  updatedAt: z.string().datetime(),
});

app.get("/api/health", async (_request, response) => {
  await pool.query("select 1");
  response.json({ ok: true });
});

app.get("/api/shape", async (request, response, next) => {
  try {
    const electricUrl = new URL("/v1/shape", config.electricUrl);

    for (const [key, value] of Object.entries(request.query)) {
      if (typeof value === "string") {
        electricUrl.searchParams.set(key, value);
      }
    }

    const upstream = await fetch(electricUrl, {
      headers: {
        accept: request.headers.accept ?? "*/*",
      },
    });

    response.status(upstream.status);
    upstream.headers.forEach((value, key) => response.setHeader(key, value));

    if (!upstream.body) {
      response.end();
      return;
    }

    Readable.fromWeb(upstream.body).pipe(response);
  } catch (error) {
    next(error);
  }
});

app.post("/api/todos/upsert", async (request, response) => {
  const payload = upsertTodoSchema.parse(request.body);

  const result = await pool.query<{
    id: string;
    title: string;
    completed: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `
      INSERT INTO ${REMOTE_TODOS_TABLE} (id, title, completed, created_at, updated_at)
      VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz)
      ON CONFLICT (id) DO UPDATE
      SET
        title = EXCLUDED.title,
        completed = EXCLUDED.completed,
        created_at = LEAST(${REMOTE_TODOS_TABLE}.created_at, EXCLUDED.created_at),
        updated_at = EXCLUDED.updated_at
      WHERE ${REMOTE_TODOS_TABLE}.updated_at <= EXCLUDED.updated_at
      RETURNING id::text, title, completed, created_at::text, updated_at::text
    `,
    [
      payload.id,
      payload.title,
      payload.completed,
      payload.createdAt,
      payload.updatedAt,
    ],
  );

  if (result.rowCount === 0) {
    response.status(409).json({
      error: "stale-write",
      message: "The server already has a newer version of this todo.",
    });
    return;
  }

  response.json({ todo: result.rows[0] });
});

app.post("/api/todos/delete", async (request, response) => {
  const payload = deleteTodoSchema.parse(request.body);

  const result = await pool.query(
    `
      DELETE FROM ${REMOTE_TODOS_TABLE}
      WHERE id = $1
        AND updated_at <= $2::timestamptz
    `,
    [payload.id, payload.updatedAt],
  );

  if (result.rowCount === 0) {
    response.status(409).json({
      error: "stale-delete",
      message: "The server already has a newer version of this todo.",
    });
    return;
  }

  response.status(204).end();
});

app.use((
  error: unknown,
  _request: express.Request,
  response: express.Response,
  _next: express.NextFunction,
) => {
  if (error instanceof z.ZodError) {
    response.status(400).json({
      error: "invalid-request",
      details: error.flatten(),
    });
    return;
  }

  console.error(error);
  response.status(500).json({
    error: "internal-error",
  });
});

const main = async () => {
  await ensureServerSchema();

  app.listen(config.port, () => {
    console.log(`Server listening on http://localhost:${config.port}`);
  });
};

main().catch(async (error) => {
  console.error(error);
  await pool.end();
  process.exit(1);
});
