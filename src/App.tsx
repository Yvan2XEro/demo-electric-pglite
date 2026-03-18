import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "@electric-sql/pglite-react";
import { usePGlite } from "./lib/db";
import {
  createTodo,
  deleteTodo,
  flushOutbox,
  getPendingCount,
  reconcileOverrides,
  startRemoteSync,
  stopRemoteSync,
  toggleTodo,
  type TodoRecord,
  updateTodo,
} from "./lib/todos";

const App = () => {
  const db = usePGlite();
  const todosResult = useLiveQuery<TodoRecord>(
    `
      SELECT id, title, completed, created_at, updated_at, is_pending, has_local_override
      FROM todos_effective
      ORDER BY completed ASC, updated_at DESC
    `,
  );
  const statsResult = useLiveQuery<{
    total: number;
    completed: number;
    pending: number;
  }>(
    `
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE completed)::int AS completed,
        (SELECT COUNT(*)::int FROM todo_outbox) AS pending
      FROM todos_effective
    `,
  );
  const todos = todosResult?.rows ?? [];
  const stats = statsResult?.rows[0] ?? {
    total: 0,
    completed: 0,
    pending: 0,
  };
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [isOnline, setIsOnline] = useState(() => window.navigator.onLine);
  const [syncReady, setSyncReady] = useState(false);
  const [syncIssue, setSyncIssue] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let intervalId = 0;
    const boot = async () => {
      try {
        await startRemoteSync(db);

        if (!cancelled) {
          setSyncReady(true);
          setSyncIssue(null);
        }

        await flushOutbox(db);
        await reconcileOverrides(db);
      } catch (error) {
        console.error(error);

        if (!cancelled) {
          setSyncIssue("Electric sync is currently unreachable.");
        }
      }

      intervalId = window.setInterval(() => {
        void flushOutbox(db);
        void reconcileOverrides(db);
      }, 2500);
    };

    const handleOnline = () => {
      setIsOnline(window.navigator.onLine);
      void flushOutbox(db);
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    void boot();

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      cancelled = true;
      if (intervalId) {
        window.clearInterval(intervalId);
      }
      stopRemoteSync();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [db]);

  const pendingCount = useMemo(() => getPendingCount(statsResult), [statsResult]);

  const handleCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const title = draft.trim();
    if (!title) {
      return;
    }

    await createTodo(db, title);
    setDraft("");
    await flushOutbox(db);
  };

  const startEditing = (todo: TodoRecord) => {
    setEditingId(todo.id);
    setEditingTitle(todo.title);
  };

  const commitEditing = async (todo: TodoRecord) => {
    const title = editingTitle.trim();

    setEditingId(null);
    setEditingTitle("");

    if (!title || title === todo.title) {
      return;
    }

    await updateTodo(db, todo, title);
    await flushOutbox(db);
  };

  return (
    <main className="shell">
      <section className="panel hero">
        <div>
          <p className="eyebrow">React + PGlite + ElectricSQL</p>
          <h1>Local-first todos that stay responsive offline.</h1>
        </div>

        <div className="status-row">
          <span className={`status-pill ${isOnline ? "online" : "offline"}`}>
            {isOnline ? "Online" : "Offline"}
          </span>
          <span className={`status-pill ${pendingCount > 0 ? "pending" : "synced"}`}>
            {pendingCount > 0 ? `${pendingCount} pending` : "All changes synced"}
          </span>
          <span className={`status-pill ${syncReady ? "synced" : "pending"}`}>
            {syncReady ? "Electric streaming" : "Connecting"}
          </span>
        </div>

        {syncIssue ? <p className="hint warning">{syncIssue}</p> : null}
      </section>

      <section className="grid">
        <article className="panel composer">
          <h2>Add a task</h2>
          <form className="composer-form" onSubmit={handleCreate}>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ship the local-first todo app"
              maxLength={280}
            />
            <button type="submit">Create</button>
          </form>
          <p className="hint">
            Writes land in PGlite instantly, queue offline, then flush to PostgreSQL when the
            network returns.
          </p>
        </article>

        <article className="panel summary">
          <h2>Overview</h2>
          <div className="summary-grid">
            <div>
              <strong>{stats.total}</strong>
              <span>Total</span>
            </div>
            <div>
              <strong>{stats.completed}</strong>
              <span>Completed</span>
            </div>
            <div>
              <strong>{pendingCount}</strong>
              <span>Queued</span>
            </div>
          </div>
        </article>
      </section>

      <section className="panel list-panel">
        <div className="list-header">
          <h2>Todos</h2>
          <p className="hint">
            Changes from other clients stream into the `todos_remote` replica and merge with local
            optimistic overrides.
          </p>
        </div>

        {todos.length === 0 ? (
          <div className="empty-state">
            <p>No todos yet.</p>
            <span>Create one above and open the app in another browser window to see sync work.</span>
          </div>
        ) : (
          <ul className="todo-list">
            {todos.map((todo) => (
              <li key={todo.id} className={`todo-card ${todo.completed ? "done" : ""}`}>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={todo.completed}
                    onChange={() => {
                      void toggleTodo(db, todo).then(() => flushOutbox(db));
                    }}
                  />
                  <span />
                </label>

                <div className="todo-body">
                  {editingId === todo.id ? (
                    <input
                      autoFocus
                      className="edit-input"
                      value={editingTitle}
                      onBlur={() => {
                        void commitEditing(todo);
                      }}
                      onChange={(event) => setEditingTitle(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          void commitEditing(todo);
                        }

                        if (event.key === "Escape") {
                          setEditingId(null);
                          setEditingTitle("");
                        }
                      }}
                    />
                  ) : (
                    <>
                      <p className="todo-title">{todo.title}</p>
                      <div className="meta-row">
                        <span>{new Date(todo.updated_at).toLocaleString()}</span>
                        {todo.is_pending ? <span>Pending sync</span> : <span>Synced</span>}
                        {todo.has_local_override ? <span>Optimistic</span> : <span>Replica</span>}
                      </div>
                    </>
                  )}
                </div>

                <div className="actions">
                  <button type="button" className="ghost" onClick={() => startEditing(todo)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      void deleteTodo(db, todo).then(() => flushOutbox(db));
                    }}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
};

export default App;
