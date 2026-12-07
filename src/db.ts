import "dotenv/config";
import pg from "pg";

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is missing.");
}

// Render's internal Postgres URL uses the private network.
// TLS is optional there; don't force certificate verification for its
// self-signed internal certificate. External URLs should use sslmode=require.
export const db = new Pool({
  connectionString,
  max: Number(process.env.DB_POOL_MAX || 5),
  connectionTimeoutMillis: 15000,
  idleTimeoutMillis: 30000,
});

db.on("error", (error) => {
  console.error("[Database] Unexpected idle client error", error);
});

export async function checkDatabase() {
  const result = await db.query("SELECT NOW() AS server_time");
  return {
    connected: true,
    serverTime: result.rows[0].server_time,
  };
}
