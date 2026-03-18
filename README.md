# Local-first Todo App

Todo application built with:

- React + TypeScript
- PGlite in the browser for local persistence
- ElectricSQL for remote-to-local replication
- PostgreSQL in Docker for shared state

## Architecture

The browser stores data in three local tables:

- `todos_remote`: replica streamed from ElectricSQL
- `todo_overrides`: optimistic local state that wins while mutations are pending
- `todo_outbox`: durable queue of remote mutations for offline replay

The UI reads from a merged SQL view named `todos_effective`, so writes remain instant even when the network is down. A background flusher replays queued mutations to the server, while Electric streams confirmed remote state back into `todos_remote`.

## Run

1. Copy the environment file:

```bash
cp .env.example .env
```

2. Start PostgreSQL and Electric:

```bash
docker compose up -d
```

3. Install dependencies:

```bash
npm install
```

4. Start the API + frontend:

```bash
npm run dev
```

The frontend runs on `http://localhost:5173` and proxies `/api/*` to the local Express server on port `30001`.

## Useful commands

```bash
npm run typecheck
npm run build
npm run db:migrate
```
