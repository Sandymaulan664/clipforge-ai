/**
 * Penyimpanan lokal IndexedDB (offline-first, Rp0, tanpa server).
 * Menyimpan:
 * - Profil video referensi (maks 5 slot — metrik + thumbnail, hemat RAM/storage)
 * - Riwayat proyek & hasil analisis
 * - Preferensi pengguna
 */

const DB_NAME = 'clipforge-ai-db';
const DB_VERSION = 1;

const STORES = {
  projects: 'projects',
  references: 'references',
  prefs: 'prefs',
};

function openDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.projects)) {
        db.createObjectStore(STORES.projects, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.references)) {
        db.createObjectStore(STORES.references, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.prefs)) {
        db.createObjectStore(STORES.prefs, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka database lokal.'));
  });
}

async function runTx(storeName, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try {
      result = fn(store);
    } catch (err) {
      reject(err);
      db.close();
      return;
    }
    tx.oncomplete = () => {
      resolve(result?.result ?? result);
      db.close();
    };
    tx.onerror = () => {
      reject(tx.error || new Error('Transaksi penyimpanan gagal.'));
      db.close();
    };
  });
}

export async function saveProjectRecord(record) {
  const safe = {
    ...record,
    updatedAt: Date.now(),
  };
  await runTx(STORES.projects, 'readwrite', (store) => store.put(safe));
  return safe;
}

export async function listProjects() {
  try {
    const items = await runTx(STORES.projects, 'readonly', (store) => store.getAll());
    return (items || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export async function deleteProjectRecord(id) {
  await runTx(STORES.projects, 'readwrite', (store) => store.delete(id));
}

export async function saveReferenceProfile(ref) {
  await runTx(STORES.references, 'readwrite', (store) => store.put(ref));
  return ref;
}

export async function listReferenceProfiles() {
  try {
    const items = await runTx(STORES.references, 'readonly', (store) => store.getAll());
    return (items || []).sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0));
  } catch {
    return [];
  }
}

export async function deleteReferenceProfile(id) {
  await runTx(STORES.references, 'readwrite', (store) => store.delete(id));
}

export async function savePref(key, value) {
  await runTx(STORES.prefs, 'readwrite', (store) => store.put({ key, value }));
}

export async function getPref(key, fallback = null) {
  try {
    const row = await runTx(STORES.prefs, 'readonly', (store) => store.get(key));
    return row ? row.value : fallback;
  } catch {
    return fallback;
  }
}

export async function clearAllLocalData() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORES.projects, STORES.references, STORES.prefs], 'readwrite');
    tx.objectStore(STORES.projects).clear();
    tx.objectStore(STORES.references).clear();
    tx.objectStore(STORES.prefs).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
