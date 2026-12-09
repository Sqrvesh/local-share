import { TransferFileItem } from '../types';

const DB_NAME = 'localshare_db';
const STORE_NAME = 'queued_files';
const KEY = 'current';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveQueuedFiles(files: TransferFileItem[]): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const serializable = files
      .filter((f) => f.file instanceof File)
      .map((f) => ({
        id: f.id,
        name: f.name,
        size: f.size,
        mimeType: f.mimeType,
        file: f.file as File,
      }));
    store.put(serializable, KEY);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // IndexedDB unavailable (e.g., private browsing)
  }
}

export async function loadQueuedFiles(): Promise<TransferFileItem[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(KEY);
    const result = await new Promise<
      Array<{ id: string; name: string; size: number; mimeType: string; file: File }> | undefined
    >((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!Array.isArray(result)) return [];
    return result.map((item) => ({
      id: item.id,
      name: item.name,
      size: item.size,
      mimeType: item.mimeType,
      progress: 0,
      transferredBytes: 0,
      speedBps: 0,
      status: 'queued',
      file: item.file,
    }));
  } catch {
    return [];
  }
}

export async function clearQueuedFiles(): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(KEY);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
