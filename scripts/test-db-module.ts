
import { checkDatabase, db } from "../src/db.js";

try {
  const result = await checkDatabase();

  console.log("DATABASE MODULE: CONNECTED");
  console.log("Server time:", result.serverTime);
} catch (error) {
  console.error("DATABASE MODULE: FAILED");
  console.error(error instanceof Error ? error.message : "Unknown error");
  process.exitCode = 1;
} finally {
  await db.end();
}
