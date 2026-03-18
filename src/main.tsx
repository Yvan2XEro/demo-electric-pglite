import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { getDb, PGliteProvider, type AppDb } from "./lib/db";
import "./styles.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Missing root element");
}

const Bootstrap = () => {
  const [db, setDb] = useState<AppDb | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    getDb()
      .then((instance) => {
        if (active) {
          setDb(instance);
        }
      })
      .catch((bootError) => {
        console.error(bootError);

        if (active) {
          setError("Failed to start the embedded PGlite database.");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  if (error) {
    return (
      <main className="shell">
        <section className="panel hero">
          <h1>Application bootstrap failed</h1>
          <p className="hint warning">{error}</p>
        </section>
      </main>
    );
  }

  if (!db) {
    return (
      <main className="shell">
        <section className="panel hero">
          <p className="eyebrow">Starting local database</p>
          <h1>Preparing your offline-first workspace…</h1>
        </section>
      </main>
    );
  }

  return (
    <PGliteProvider db={db}>
      <App />
    </PGliteProvider>
  );
};

createRoot(rootElement).render(<Bootstrap />);
