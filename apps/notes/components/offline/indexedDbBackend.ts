import { TABLES, type Backend, type Transaction } from "./noteStore.ts";

const NAME = "fm-notes";
const VERSION = 1;
const END = "￿";

interface Request<T> {
  result: T;
  error: unknown;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
}

interface ObjectStore {
  get: (key: string) => Request<unknown>;
  put: (value: string, key: string) => Request<unknown>;
  delete: (key: string) => Request<unknown>;
  getAllKeys: (range: unknown) => Request<unknown[]>;
  getAll: (range: unknown) => Request<unknown[]>;
}

interface IdbTransaction {
  objectStore: (name: string) => ObjectStore;
  abort: () => void;
  error: unknown;
  oncomplete: (() => void) | null;
  onabort: (() => void) | null;
}

interface Database {
  objectStoreNames: { contains: (name: string) => boolean };
  createObjectStore: (name: string) => unknown;
  transaction: (names: readonly string[], mode: "readwrite") => IdbTransaction;
  onversionchange: (() => void) | null;
  onclose: (() => void) | null;
  close: () => void;
}

interface OpenRequest extends Request<Database> {
  onupgradeneeded: (() => void) | null;
}

export interface IdbEnvironment {
  indexedDB: { open: (name: string, version: number) => unknown };
  IDBKeyRange: { bound: (lower: string, upper: string) => unknown };
}

function settled<T>(request: Request<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function statements(transaction: IdbTransaction, environment: IdbEnvironment): Transaction {
  return {
    get: async (table, key) => (await settled(transaction.objectStore(table).get(key))) as string | undefined,
    put: async (table, key, value) => {
      await settled(transaction.objectStore(table).put(value, key));
    },
    remove: async (table, key) => {
      await settled(transaction.objectStore(table).delete(key));
    },
    entries: async (table, prefix) => {
      const range = environment.IDBKeyRange.bound(prefix, prefix + END);
      const store = transaction.objectStore(table);
      const [keys, values] = await Promise.all([settled(store.getAllKeys(range)), settled(store.getAll(range))]);
      return keys.map((key, index) => [key as string, values[index] as string]);
    },
  };
}

export function indexedDbBackend(environment: IdbEnvironment): Backend {
  let database: Promise<Database> | null = null;

  const ready = () => {
    database ??= new Promise<Database>((resolve, reject) => {
      const request = environment.indexedDB.open(NAME, VERSION) as OpenRequest;
      request.onupgradeneeded = () => {
        for (const table of TABLES) {
          if (!request.result.objectStoreNames.contains(table)) request.result.createObjectStore(table);
        }
      };
      request.onsuccess = () => {
        const opened = request.result;
        opened.onversionchange = () => {
          opened.close();
          database = null;
        };
        opened.onclose = () => {
          database = null;
        };
        resolve(opened);
      };
      request.onerror = () => {
        database = null;
        reject(request.error);
      };
    });
    return database;
  };

  return {
    async run<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
      const transaction = (await ready()).transaction(TABLES, "readwrite");
      const committed = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error("the local store write was aborted"));
      });
      committed.catch(() => undefined);
      let result: T;
      try {
        result = await work(statements(transaction, environment));
      } catch (error) {
        try {
          transaction.abort();
        } catch (alreadyFinished) {
          console.warn("[notes] the local store write had already ended", alreadyFinished);
        }
        throw error;
      }
      await committed;
      return result;
    },
  };
}
