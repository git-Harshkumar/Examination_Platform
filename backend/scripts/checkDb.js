/**
 * Verifies the database connection — uses the same pool as the API.
 * Usage: npm run db:check
 */
const pool = require('../src/config/db');

(async () => {
  try {
    const res = await pool.query(
      `SELECT NOW() AS server_time,
              current_database() AS db,
              current_user AS db_user,
              version() AS version,
              (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS ssl`
    );
    const row = res.rows[0];
    console.log('Connected OK.');
    console.log('  server_time:', row.server_time);
    console.log('  database:   ', row.db);
    console.log('  db_user:    ', row.db_user);
    console.log('  tls:        ', row.ssl ? 'yes' : 'no');
    console.log('  version:    ', String(row.version).split(',')[0]);
    process.exit(0);
  } catch (err) {
    console.error('NOT connected:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
})();
