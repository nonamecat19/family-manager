import { TABLES, type Backend, type Table, type Transaction } from "./noteStore.ts";

export interface SqliteStatements {
  runAsync: (source: string, ...params: string[]) => Promise<unknown>;
  getAllAsync: <T>(source: string, ...params: string[]) => Promise<T[]>;
}

export interface SqliteDriver {
  execAsync: (source: string) => Promise<void>;
  withExclusiveTransactionAsync: (task: (transaction: SqliteStatements) => Promise<void>) => Promise<void>;
}

const END = "￿";

function statements(sql: SqliteStatements): Transaction {
  return {
    get: async (table, key) => {
      const rows = await sql.getAllAsync<{ value: string }>(`SELECT value FROM ${table} WHERE key = ?`, key);
      return rows[0]?.value;
    },
    put: async (table, key, value) => {
      await sql.runAsync(`INSERT OR REPLACE INTO ${table} (key, value) VALUES (?, ?)`, key, value);
    },
    remove: async (table, key) => {
      await sql.runAsync(`DELETE FROM ${table} WHERE key = ?`, key);
    },
    entries: async (table, prefix) => {
      const rows = await sql.getAllAsync<{ key: string; value: string }>(
        `SELECT key, value FROM ${table} WHERE key >= ? AND key < ? ORDER BY key`,
        prefix,
        prefix + END,
      );
      return rows.map((row) => [row.key, row.value]);
    },
  };
}

const create = (table: Table) => `CREATE TABLE IF NOT EXISTS ${table} (key TEXT PRIMARY KEY, value TEXT NOT NULL);`;

export function sqliteBackend(open: () => Promise<SqliteDriver>): Backend {
  let database: Promise<SqliteDriver> | null = null;
  let tail: Promise<unknown> = Promise.resolve();

  const ready = () => {
    database ??= open()
      .then(async (driver) => {
        await driver.execAsync(TABLES.map(create).join("\n"));
        return driver;
      })
      .catch((error: unknown) => {
        database = null;
        throw error;
      });
    return database;
  };

  return {
    run<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
      const task = async () => {
        const driver = await ready();
        let result: T | undefined;
        await driver.withExclusiveTransactionAsync(async (sql) => {
          result = await work(statements(sql));
        });
        return result as T;
      };
      const next = tail.then(task, task);
      tail = next.catch(() => undefined);
      return next;
    },
  };
}
