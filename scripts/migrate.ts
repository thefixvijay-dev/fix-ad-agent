import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { db } from '../src/db.js';

async function main() {
  const files = (await readdir(resolve('migrations')))
    .filter((name) => /^\\d+_[a-z0-9_-]+\\.sql$/i.test(name))
    .sort();
  for (const file of files) {
    const sql = await readFile(resolve('migrations', file), 'utf8');
    await db.query(sql);
    console.log(`Migration ${file} completed.`);
  }
}

main().catch((error) => {
  console.error('Database migration failed:', error);
  process.exitCode = 1;
}).finally(async () => { await db.end(); });
