/**
 * Nocturne Field — offline storage.
 *
 * Observations, full-resolution originals, and settings live in IndexedDB.
 * Some environments (private browsing, restrictive webviews) refuse to open
 * an IndexedDB, so every operation degrades to a JSON and base64 archive in
 * localStorage behind the same API.
 */

const DATABASE_NAME = 'nocturne-field';
const DATABASE_VERSION = 1;
const ENTRY_STORE = 'entries';
const SETTINGS_STORE = 'settings';
const LOCAL_ENTRIES_KEY = 'nocturne-field.entries.v1';

let databasePromise;
let useLocalStorage = false;

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('The on-device database request failed.'));
  });
}

function openDatabase() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) {
        reject(new Error('IndexedDB is not available.'));
        return;
      }
      const request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(ENTRY_STORE)) {
          const store = database.createObjectStore(ENTRY_STORE, { keyPath: 'id' });
          store.createIndex('observedAt', 'observedAt', { unique: false });
        }
        if (!database.objectStoreNames.contains(SETTINGS_STORE)) {
          database.createObjectStore(SETTINGS_STORE, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => database.close();
        resolve(database);
      };
      request.onerror = () => reject(request.error || new Error('Could not open the on-device database.'));
      request.onblocked = () => reject(new Error('The on-device database is blocked by another tab.'));
    }).catch((error) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

async function availableDatabase() {
  if (useLocalStorage) return null;
  try {
    return await openDatabase();
  } catch {
    useLocalStorage = true;
    return null;
  }
}

function compareEntries(a, b) {
  return new Date(b.date || b.observedAt || b.createdAt || 0) - new Date(a.date || a.observedAt || a.createdAt || 0);
}

function readRawLocalEntries() {
  try {
    const value = globalThis.localStorage?.getItem(LOCAL_ENTRIES_KEY);
    if (!value) return [];
    const entries = JSON.parse(value);
    return Array.isArray(entries) ? entries : [];
  } catch (error) {
    if (error instanceof SyntaxError) return [];
    throw new Error('Local observation storage is unavailable in this browser.', { cause: error });
  }
}

function writeRawLocalEntries(entries) {
  try {
    globalThis.localStorage?.setItem(LOCAL_ENTRIES_KEY, JSON.stringify(entries));
    if (!globalThis.localStorage) throw new Error('localStorage is not available.');
  } catch (error) {
    throw new Error(
      'Could not save locally. Browser storage may be full or unavailable; try a smaller attachment, or export and remove old entries.',
      { cause: error },
    );
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Could not read an attached file.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const [header, data] = String(dataUrl).split(',');
  const type = header.match(/^data:([^;]+)/)?.[1] || 'application/octet-stream';
  const binary = globalThis.atob(data || '');
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

async function serializeForLocalStorage(entry) {
  const serialized = { ...entry };
  serialized.attachments = await Promise.all((entry.attachments || []).map(async (attachment) => {
    const clean = { ...attachment };
    delete clean.previewUrl;
    clean.dataUrl = attachment.blob ? await blobToDataUrl(attachment.blob) : null;
    delete clean.blob;
    return clean;
  }));
  return serialized;
}

async function deserializeFromLocalStorage(entry) {
  return {
    ...entry,
    attachments: await Promise.all((entry.attachments || []).map(async (attachment) => {
      const clean = { ...attachment };
      clean.blob = attachment.dataUrl ? dataUrlToBlob(attachment.dataUrl) : null;
      delete clean.dataUrl;
      return clean;
    })),
  };
}

function withoutRuntimeValues(entry) {
  const clean = { ...entry };
  delete clean.thumbnail;
  delete clean.thumbnailUrl;
  return {
    ...clean,
    attachments: (entry.attachments || []).map((attachment) => {
      const cleanAttachment = { ...attachment };
      delete cleanAttachment.previewUrl;
      return cleanAttachment;
    }),
  };
}

/** Every saved observation, newest first. */
export async function listFieldEntries() {
  const database = await availableDatabase();
  if (!database) {
    const entries = await Promise.all(readRawLocalEntries().map(deserializeFromLocalStorage));
    return entries.sort(compareEntries);
  }
  const transaction = database.transaction(ENTRY_STORE, 'readonly');
  const entries = await requestResult(transaction.objectStore(ENTRY_STORE).getAll());
  return entries.sort(compareEntries);
}

/** Save or replace one observation. */
export async function saveFieldEntry(entry) {
  if (!entry?.id) throw new Error('An observation needs an ID before it can be saved.');
  const clean = withoutRuntimeValues(entry);
  const database = await availableDatabase();
  if (!database) {
    const entries = readRawLocalEntries();
    const serialized = await serializeForLocalStorage(clean);
    const index = entries.findIndex((item) => item.id === entry.id);
    if (index === -1) entries.push(serialized);
    else entries[index] = serialized;
    writeRawLocalEntries(entries);
    return clean;
  }
  const transaction = database.transaction(ENTRY_STORE, 'readwrite');
  await requestResult(transaction.objectStore(ENTRY_STORE).put(clean));
  return clean;
}

/** Remove one observation. */
export async function deleteFieldEntry(id) {
  const database = await availableDatabase();
  if (!database) {
    writeRawLocalEntries(readRawLocalEntries().filter((entry) => entry.id !== id));
    return;
  }
  const transaction = database.transaction(ENTRY_STORE, 'readwrite');
  await requestResult(transaction.objectStore(ENTRY_STORE).delete(id));
}

/** Fetch one stored attachment blob. */
export async function getFieldFile(entryId, attachmentId) {
  const entries = await listFieldEntries();
  const entry = entries.find((item) => item.id === entryId);
  return entry?.attachments?.find((attachment) => attachment.id === attachmentId)?.blob || null;
}

/** Read a persisted setting. */
export async function readSetting(key, fallback = null) {
  const database = await availableDatabase();
  if (!database) {
    try {
      const value = globalThis.localStorage?.getItem(`nocturne-field.setting.${key}`);
      return value === null || value === undefined ? fallback : JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  const transaction = database.transaction(SETTINGS_STORE, 'readonly');
  const record = await requestResult(transaction.objectStore(SETTINGS_STORE).get(key));
  return record ? record.value : fallback;
}

/** Persist a setting. */
export async function writeSetting(key, value) {
  const database = await availableDatabase();
  if (!database) {
    try {
      globalThis.localStorage?.setItem(`nocturne-field.setting.${key}`, JSON.stringify(value));
    } catch {
      // A failed preference write is not worth interrupting the session for.
    }
    return;
  }
  const transaction = database.transaction(SETTINGS_STORE, 'readwrite');
  await requestResult(transaction.objectStore(SETTINGS_STORE).put({ key, value }));
}

/** Which storage backend is actually in use. */
export function getFieldStorageMode() {
  return useLocalStorage ? 'localStorage' : 'indexedDB';
}
