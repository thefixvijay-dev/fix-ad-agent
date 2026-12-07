import "dotenv/config";
import pg from "pg";

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 15000,
});

try {
  const result = await pool.query("SELECT NOW()");
  console.log("SUCCESS:", result.rows[0]);
} catch (error: any) {
  console.log("ERROR NAME:", error.name);
  console.log("ERROR CODE:", error.code || "Not provided");
  console.log("ERROR MESSAGE:", error.message);
} finally {
  await pool.end();
}
