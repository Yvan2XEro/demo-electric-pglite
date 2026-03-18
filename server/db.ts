import { Pool } from "pg";
import { config } from "./config.js";
import { TODOS_TABLE_SQL } from "./schema.js";

export const pool = new Pool({
  connectionString: config.databaseUrl,
});

export const ensureServerSchema = async () => {
  await pool.query(TODOS_TABLE_SQL);
};
