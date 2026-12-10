const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const config = require('./env');

let pgPool = null;
let pgliteInstance = null;
let driverMode = null; // 'pg' | 'pglite'
let initPromise = null;

/**
 * Initialize either standard PostgreSQL Pool (Supabase / PostgreSQL)
 * or embedded PGlite PostgreSQL (for local dev / automated testing without an external PG daemon).
 */
async function initDb() {
  if (driverMode) return driverMode;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (config.databaseUrl) {
      pgPool = new Pool({
        connectionString: config.databaseUrl,
        ssl: config.databaseSsl ? { rejectUnauthorized: false } : false,
        max: 15,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
      });
      // Quick connectivity check
      await pgPool.query('SELECT 1');
      driverMode = 'pg';
      return driverMode;
    }

    // Embedded real PostgreSQL via PGlite
    const { PGlite } = require('@electric-sql/pglite');
    const dataDir = config.isTest || config.pgliteDataDir === 'memory://'
      ? 'memory://'
      : path.resolve(config.pgliteDataDir);

    if (dataDir !== 'memory://') {
      fs.mkdirSync(dataDir, { recursive: true });
      pgliteInstance = new PGlite(dataDir);
    } else {
      pgliteInstance = new PGlite();
    }
    await pgliteInstance.waitReady;
    driverMode = 'pglite';
    return driverMode;
  })();

  return initPromise;
}

async function query(text, params = []) {
  await initDb();
  if (driverMode === 'pg') {
    return pgPool.query(text, params);
  }
  const res = await pgliteInstance.query(text, params);
  return {
    rows: res.rows || [],
    rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
  };
}

async function execSql(sqlText) {
  await initDb();
  if (driverMode === 'pg') {
    const client = await pgPool.connect();
    try {
      await client.query(sqlText);
    } finally {
      client.release();
    }
    return;
  }
  await pgliteInstance.exec(sqlText);
}

/**
 * Run a callback inside a real PostgreSQL ACID transaction.
 * Supports SELECT ... FOR UPDATE row locking to prevent stock overselling.
 */
async function withTransaction(fn) {
  await initDb();
  if (driverMode === 'pg') {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn({
        query: (text, params = []) => client.query(text, params),
      });
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {
        // ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  return pgliteInstance.transaction(async (tx) => {
    const wrappedClient = {
      query: async (text, params = []) => {
        const res = await tx.query(text, params);
        return {
          rows: res.rows || [],
          rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
        };
      },
    };
    return fn(wrappedClient);
  });
}

async function closeDb() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
  }
  driverMode = null;
  initPromise = null;
}

function getDriverMode() {
  return driverMode || (config.databaseUrl ? 'pg' : 'pglite');
}

module.exports = {
  initDb,
  query,
  execSql,
  withTransaction,
  closeDb,
  getDriverMode,
};
