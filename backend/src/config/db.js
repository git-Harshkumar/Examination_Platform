const { Pool } = require('pg');
const fs = require('fs');
require('dotenv').config();

// Single connection string, read from the environment. Nothing about the
// database host, user or password belongs in the code.
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    'DATABASE_URL is not set. Copy backend/.env.example to backend/.env and paste your ' +
      'Supabase session-pooler connection string into DATABASE_URL.'
  );
}

// TLS is on unless it is explicitly turned off for a local Postgres that has no
// TLS configured. Supabase requires TLS.
const sslEnabled = String(process.env.DB_SSL ?? 'true').toLowerCase() !== 'false';

function buildSsl() {
  if (!sslEnabled) {
    console.warn('[db] DB_SSL=false — connecting without TLS. Use this only against a local database.');
    return false;
  }

  // Supabase signs its database certificates with its own root CA, which Node
  // does not trust by default. Set DB_SSL_CA to that certificate (PEM text or a
  // path to the file) to verify the chain instead of only encrypting.
  const ca = process.env.DB_SSL_CA;
  if (ca) {
    const pem = ca.includes('BEGIN CERTIFICATE') ? ca : fs.readFileSync(ca, 'utf8');
    return { ca: pem, rejectUnauthorized: true };
  }

  // Encrypted, but the certificate chain is not verified.
  return { rejectUnauthorized: false };
}

const pool = new Pool({
  connectionString,
  ssl: buildSsl(),
  // Supabase's pooler gives each project a limited number of client slots, and
  // each app instance holds its connections until they idle out. Keep the pool
  // small: one Render web service needs a handful of connections, not dozens.
  max: Number(process.env.DB_POOL_MAX || 5),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  keepAlive: true,
});

// Without this, an idle client dropped by the pooler (or by a network blip)
// takes the whole process down as an unhandled error event.
pool.on('error', (err) => {
  console.error('[db] idle client error:', err.message);
});

module.exports = pool;
