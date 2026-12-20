import type { VoiceRecording } from './types';

const DB_NAME = 'facade_horror_voices_v1';
const STORE_NAME = 'recordings';
const DB_VERSION = 1;

let memoryFallback: VoiceRecording[] = [];
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openVoiceDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

interface StoredVoiceRow {
  id: string;
  label: string;
  mimeType: string;
  createdAt: number;
  durationMs: number;
  source: 'player_death' | 'custom_crew';
  data?: ArrayBuffer | Uint8Array;
  blob?: Blob;
}

function normalizeToArrayBuffer(raw?: ArrayBuffer | Uint8Array): ArrayBuffer | null {
  if (!raw) return null;
  if (raw instanceof ArrayBuffer) {
    return raw.byteLength > 0 ? raw.slice(0) : null;
  }
  if (raw instanceof Uint8Array) {
    return raw.byteLength > 0 ? raw.slice().buffer : null;
  }
  return null;
}

export async function saveVoiceRecording(recording: VoiceRecording): Promise<void> {
  let bytes: ArrayBuffer | null = normalizeToArrayBuffer(recording.data);
  if (!bytes && recording.blob && recording.blob.size > 0) {
    try {
      bytes = await recording.blob.arrayBuffer();
    } catch {
      bytes = null;
    }
  }
  if (!bytes || bytes.byteLength === 0) {
    throw new Error('Recording audio data is empty.');
  }

  const mimeType = recording.mimeType || recording.blob?.type || 'audio/webm';
  const normalized: VoiceRecording = {
    id: recording.id,
    label: recording.label,
    mimeType,
    createdAt: recording.createdAt,
    durationMs: recording.durationMs,
    source: recording.source,
    data: bytes.slice(0),
    blob: new Blob([bytes.slice(0)], { type: mimeType }),
  };

  memoryFallback = [normalized, ...memoryFallback.filter((r) => r.id !== normalized.id)].slice(0, 12);
  const db = await openVoiceDb();
  if (!db) return;

  const row: StoredVoiceRow = {
    id: normalized.id,
    label: normalized.label,
    mimeType: normalized.mimeType,
    createdAt: normalized.createdAt,
    durationMs: normalized.durationMs,
    source: normalized.source,
    data: bytes.slice(0),
  };

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadAllVoiceRecordings(): Promise<VoiceRecording[]> {
  const db = await openVoiceDb();
  if (!db) return [...memoryFallback];

  const rows = await new Promise<StoredVoiceRow[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.getAll();
      request.onsuccess = () => {
        resolve(Array.isArray(request.result) ? (request.result as StoredVoiceRow[]) : []);
      };
      request.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });

  if (rows.length === 0 && memoryFallback.length > 0) {
    return [...memoryFallback];
  }

  const out: VoiceRecording[] = [];
  for (const row of rows) {
    let bytes = normalizeToArrayBuffer(row.data);
    let mimeType = row.mimeType || '';
    if (!bytes && row.blob && typeof row.blob.arrayBuffer === 'function' && row.blob.size > 0) {
      try {
        bytes = await row.blob.arrayBuffer();
        if (!mimeType) mimeType = row.blob.type || 'audio/webm';
      } catch {
        bytes = null;
      }
    }
    if (!mimeType) mimeType = 'audio/webm';
    const blob = bytes ? new Blob([bytes.slice(0)], { type: mimeType }) : row.blob || new Blob([], { type: mimeType });
    out.push({
      id: row.id,
      label: row.label,
      mimeType,
      createdAt: row.createdAt,
      durationMs: row.durationMs,
      source: row.source,
      data: bytes ? bytes.slice(0) : undefined,
      blob,
    });
  }

  out.sort((a, b) => b.createdAt - a.createdAt);
  memoryFallback = out;
  return out;
}

export async function deleteVoiceRecording(id: string): Promise<void> {
  memoryFallback = memoryFallback.filter((r) => r.id !== id);
  const db = await openVoiceDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllVoiceRecordings(): Promise<void> {
  memoryFallback = [];
  const db = await openVoiceDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
