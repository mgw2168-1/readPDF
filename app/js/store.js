/* 本机存储:IndexedDB 保存书籍与进度,不上传任何文件。 */

const DB_NAME = 'tingshu';
const DB_VERSION = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('content')) db.createObjectStore('content', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(db, stores, mode) {
  return db.transaction(stores, mode);
}

function reqToPromise(req) {
  return new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

export async function listBooks() {
  const db = await openDB();
  const all = await reqToPromise(tx(db, ['books'], 'readonly').objectStore('books').getAll());
  return all.sort((a, b) => (b.lastOpenedAt || b.createdAt) - (a.lastOpenedAt || a.createdAt));
}

export async function getContent(id) {
  const db = await openDB();
  return reqToPromise(tx(db, ['content'], 'readonly').objectStore('content').get(id));
}

export async function saveBook(meta, content) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const t = tx(db, ['books', 'content'], 'readwrite');
    t.objectStore('books').put(meta);
    t.objectStore('content').put(content);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

export async function updateBook(meta) {
  const db = await openDB();
  return reqToPromise(tx(db, ['books'], 'readwrite').objectStore('books').put(meta));
}

export async function deleteBook(id) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const t = tx(db, ['books', 'content'], 'readwrite');
    t.objectStore('books').delete(id);
    t.objectStore('content').delete(id);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'b-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
}
