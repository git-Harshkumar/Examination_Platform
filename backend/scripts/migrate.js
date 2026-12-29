/**
 * Applies every pending migration in scripts/migrations/ to the database in
 * DATABASE_URL, in filename order, each inside its own transaction.
 *
 * Usage: npm run db:migrate
 *
 * Applied files are recorded in schema_migrations, so re-running is a no-op.
 * The migration files are written idempotently as well (IF NOT EXISTS /
 * CREATE OR REPLACE), so they are also safe if the tracking table is lost.
 *
 * Unlike db:setup, this never drops anything: it upgrades a live database.
 */
const fs = require('fs');
const path = require('path');
const pool = require('../src/config/db');

const dir = path.join(__dirname, 'migrations');

const host = (() => {
  try {
    return new URL(process.env.DATABASE_URL).hostname;
  } catch {
    return '(unknown host)';
  }
})();

(async () => {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  if (files.length === 0) {
    console.log('No migrations found.');
    await pool.end();
    return;
  }

  const client = await pool.connect();
  let failed = false;
  try {
    client.on('notice', (n) => console.log(`NOTICE: ${n.message}`));

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename   TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const { rows } = await client.query('SELECT filename FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.filename));

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`skip   ${file} (already applied)`);
        continue;
      }
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`apply  ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`FAILED ${file}: ${err.message}`);
        failed = true;
        break;
      }
    }

    if (!failed) console.log(`Database up to date on ${host}.`);
  } catch (err) {
    console.error('Migration run failed:', err.message);
    failed = true;
  } finally {
    client.release();
    await pool.end();
  }

  if (failed) process.exitCode = 1;
})();
