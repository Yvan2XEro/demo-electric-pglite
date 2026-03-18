import { pool, ensureServerSchema } from "../db.js";

const main = async () => {
  await ensureServerSchema();
  await pool.end();
};

main().catch(async (error) => {
  console.error(error);
  await pool.end();
  process.exit(1);
});
