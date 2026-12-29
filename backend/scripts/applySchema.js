/**
 * Applies a schema SQL file to the database in DATABASE_URL.
 * Usage: npm run db:setup            (applies scripts/setup.sql)
 *        npm run db:setup -- scripts/setup_render.sql
 *
 * The whole file runs as one multi-statement query, so it is applied in a single
 * implicit transaction: it either lands completely or not at all. It works through
 * Supabase's session pooler because it uses no prepared statements.
 *
 * setup.sql starts with DROP TABLE ... CASCADE, so against a database that is not
 * local it refuses to run without --yes.
 */
const fs = require('fs');
const path = require('path');
const pool = require('../src/config/db');

const args = process.argv.slice(2);
const yes = args.includes('--yes');
const file = args.find((a) => !a.startsWith('--')) || 'setup.sql';
const sqlPath = path.resolve(__dirname, file);

if (!fs.existsSync(sqlPath)) {
  console.error(`Schema file not found: ${sqlPath}`);
  process.exit(1);
}

const sql = fs.readFileSync(sqlPath, 'utf8');
const host = (() => {
  try {
    return new URL(process.env.DATABASE_URL).hostname;
  } catch {
    return '';
  }
})();
const isLocal = /^(localhost|127\.0\.0\.1|::1)$/.test(host);

if (!isLocal && !yes) {
  console.error(
    `Refusing to run ${file} against "${host}": it drops and recreates every table.\n` +
      'If this is a fresh, empty database, re-run with --yes:\n' +
      `  npm run db:setup -- ${file} --yes`
  );
  process.exit(1);
}

(async () => {
  const client = await pool.connect();
  try {
    client.on('notice', (n) => console.log(`NOTICE: ${n.message}`));
    await client.query(sql);
    console.log(`Applied ${file} to ${host}.`);
  } catch (err) {
    console.error(`Failed to apply ${file}:`, err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
})();
