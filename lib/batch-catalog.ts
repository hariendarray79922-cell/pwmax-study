export type PublicBatch = Record<string, unknown> & { id: string };
type Catalogue = { items: PublicBatch[]; total: number; revision: string; storedAt: number };

const SOURCES = [
  'https://catalog.pwmax.live/batches.json',
  'https://pwmax-catalog.hariendarray79922.workers.dev/batches.json',
];
const FRESH_MS = 14 * 24 * 60 * 60 * 1000;
const RETAIN_MS = 90 * 24 * 60 * 60 * 1000;
let memory: Catalogue | null = null;
let pending: Promise<Catalogue> | null = null;

function valid(value: unknown): value is Catalogue {
  if (!value || typeof value !== 'object') return false;
  const x = value as Catalogue;
  return Array.isArray(x.items) && x.items.length > 0 && x.total === x.items.length &&
    typeof x.revision === 'string' && Number.isFinite(x.storedAt) && x.storedAt > 0 &&
    x.items.every(item => item && typeof item.id === 'string' && item.id.length > 0) &&
    new Set(x.items.map(item => item.id)).size === x.total;
}

// IndexedDB can retain the complete catalogue without localStorage's small quota.
async function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise(resolve => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) { db?.close(); return; }
      settled = true; clearTimeout(timer); resolve(db);
    };
    const timer = setTimeout(() => finish(null), 2000);
    try {
      const request = indexedDB.open('pwmax-public-catalog', 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('catalogue')) request.result.createObjectStore('catalogue');
      };
      request.onsuccess = () => finish(request.result);
      request.onerror = () => finish(null);
      request.onblocked = () => finish(null);
    } catch { finish(null); }
  });
}

async function readSaved(): Promise<Catalogue | null> {
  const db = await database();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction('catalogue', 'readonly');
      const request = tx.objectStore('catalogue').get('all');
      request.onsuccess = () => resolve(valid(request.result) ? request.result : null);
      request.onerror = () => resolve(null);
      tx.oncomplete = tx.onabort = () => { db.close(); resolve(null); };
    } catch { db.close(); resolve(null); }
  });
}

async function save(value: Catalogue) {
  const db = await database();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction('catalogue', 'readwrite');
      tx.objectStore('catalogue').put(value, 'all');
      tx.oncomplete = tx.onabort = tx.onerror = () => { db.close(); resolve(); };
    } catch { db.close(); resolve(); }
  });
}

async function refresh(): Promise<Catalogue> {
  const saved = memory || await readSaved();
  const age = saved ? Math.max(0, Date.now() - saved.storedAt) : Infinity;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (saved && (age < FRESH_MS || (offline && age < RETAIN_MS))) return memory = saved;
  if (!offline) {
    for (const url of SOURCES) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const response = await fetch(url, { credentials: 'omit', cache: 'default', signal: controller.signal, headers: { accept: 'application/json' } });
        if (!response.ok) throw Error('Catalogue unavailable');
        const payload = await response.json();
        const value = { items: payload.items, total: payload.total, revision: payload.revision, storedAt: Date.now() };
        if (payload.success !== true || payload.schemaVersion !== 1 || !valid(value)) throw Error('Incomplete catalogue');
        memory = value;
        await save(value);
        return value;
      } catch { /* Try the independent static hostname, then the last complete saved copy. */ }
      finally { clearTimeout(timer); }
    }
  }
  if (saved && age < RETAIN_MS) return memory = saved;
  throw Error(offline ? 'You are offline. Connect once to save the batch catalogue.' : 'Unable to load the batch catalogue. Please retry.');
}

export function loadBatchCatalogue(signal?: AbortSignal): Promise<Catalogue> {
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  // One download across concurrent renders. Cancelling a render does not cancel other consumers.
  if (!pending) pending = refresh().finally(() => { pending = null; });
  const work = pending;
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
    work.then(value => { if (!signal.aborted) resolve(value); }, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}
