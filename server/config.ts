import dotenv from "dotenv";

dotenv.config();

const required = (name: string, fallback?: string) => {
  const value = process.env[name] ?? fallback;

  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
};

export const config = {
  databaseUrl: required(
    "DATABASE_URL",
    "postgresql://postgres:password@localhost:54321/electric",
  ),
  electricUrl: required("ELECTRIC_URL", "http://localhost:30000"),
  port: Number.parseInt(process.env.PORT ?? "30001", 10),
};
