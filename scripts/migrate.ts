import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { db } from '../src/db.js';

async function main() {
  const sql = await readFile(resolve('migrations/001_initial_schema.sql'), 'utf8');
  await db.query(sql);
  console.log('Database migration 001 completed.');
}

main().catch((error) => { console.error('Database migration failed:', error); process.exitCode = 1; }).finally(async () => { await db.end(); });
