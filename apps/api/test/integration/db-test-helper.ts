import { createDatabase, type Database } from '@makemyentry/database';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export interface IntegrationTestDb {
  db: Database;
  close: () => Promise<void>;
}

/**
 * Resolves the PostgreSQL connection string for integration tests.
 * Prefers TEST_DATABASE_URL, falling back to DATABASE_URL from root .env.
 */
export function resolveTestDatabaseUrl(): string {
  if (!process.env.TEST_DATABASE_URL && !process.env.DATABASE_URL) {
    const rootEnvPath = resolve(process.cwd(), '../../.env');
    if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(rootEnvPath);
    }
  }

  const connectionString =
    process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      'TEST_DATABASE_URL or DATABASE_URL must be set to run PostgreSQL integration tests.',
    );
  }

  return connectionString;
}

/**
 * Creates a real Drizzle + postgres-js client for PostgreSQL integration tests.
 */
export function createIntegrationTestDb(): IntegrationTestDb {
  const { client, db } = createDatabase(resolveTestDatabaseUrl());

  return {
    db,
    close: async () => {
      await client.end();
    },
  };
}
