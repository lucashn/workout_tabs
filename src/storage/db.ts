export const DB_NAME = 'workout-tabs-db';
export const DB_VERSION = 3;

export type StoreName = 'tabs' | 'tabBlobs' | 'workouts' | 'assets' | 'backingTracks' | 'libraryFolders';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction!;

      const tabsStore = db.objectStoreNames.contains('tabs')
        ? tx.objectStore('tabs')
        : db.createObjectStore('tabs', { keyPath: 'id' });

      const tabBlobsStore = db.objectStoreNames.contains('tabBlobs')
        ? tx.objectStore('tabBlobs')
        : db.createObjectStore('tabBlobs', { keyPath: 'id' });

      if (!db.objectStoreNames.contains('workouts')) {
        const workoutsStore = db.createObjectStore('workouts', { keyPath: 'id' });
        workoutsStore.createIndex('byTabId', 'tabId', { unique: false });
      }

      if (!db.objectStoreNames.contains('assets')) {
        db.createObjectStore('assets', { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains('backingTracks')) {
        db.createObjectStore('backingTracks', { keyPath: 'tabId' });
      }

      if (!db.objectStoreNames.contains('libraryFolders')) {
        db.createObjectStore('libraryFolders', { keyPath: 'id' });
      }

      // Migrate v1 -> v2: move binary `data` out of `tabs` into `tabBlobs`
      if (event.oldVersion > 0 && event.oldVersion < 2) {
        const cursorReq = tabsStore.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          const record = cursor.value as Record<string, unknown>;
          if (record && record.data) {
            tabBlobsStore.put({ id: record.id, data: record.data });
            const { data: _data, ...meta } = record;
            cursor.update(meta);
          }
          cursor.continue();
        };
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Falha ao abrir IndexedDB'));
    };

    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('IndexedDB bloqueado por outra aba.'));
    };
  });

  return dbPromise;
}

export async function resetDbConnection(): Promise<void> {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // ignore close errors
    }
    dbPromise = null;
  }
}

export async function runTx<T>(
  stores: StoreName | StoreName[],
  mode: IDBTransactionMode,
  executor: (tx: IDBTransaction) => IDBRequest<T> | void
): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result: T;
    let settled = false;

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err ?? new Error('Erro na transação IndexedDB'));
    };

    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error ?? new Error('Transação IndexedDB abortada'));

    try {
      const req = executor(tx);
      if (req) {
        req.onsuccess = () => {
          result = req.result;
        };
        req.onerror = () => fail(req.error);
      }
    } catch (err) {
      fail(err);
      try {
        tx.abort();
      } catch {
        // ignore abort error
      }
    }
  });
}

export function idbGet<T>(storeName: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return runTx<T | undefined>(storeName, 'readonly', (tx) => tx.objectStore(storeName).get(key));
}

export async function idbGetAll<T>(storeName: StoreName): Promise<T[]> {
  const res = await runTx<T[]>(storeName, 'readonly', (tx) => tx.objectStore(storeName).getAll());
  return res ?? [];
}

export async function idbGetAllByIndex<T>(
  storeName: StoreName,
  indexName: string,
  query: IDBValidKey
): Promise<T[]> {
  const res = await runTx<T[]>(storeName, 'readonly', (tx) =>
    tx.objectStore(storeName).index(indexName).getAll(query)
  );
  return res ?? [];
}

export async function idbPut<T>(storeName: StoreName, value: T): Promise<void> {
  await runTx(storeName, 'readwrite', (tx) => {
    tx.objectStore(storeName).put(value);
  });
}

export async function idbDelete(storeName: StoreName, key: IDBValidKey): Promise<void> {
  await runTx(storeName, 'readwrite', (tx) => {
    tx.objectStore(storeName).delete(key);
  });
}
