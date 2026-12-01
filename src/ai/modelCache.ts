import type { ModelAssetSpec } from '../types/sanitise';

const DB_NAME = 'brevitech-sanitise-models';
const DB_VERSION = 1;
const STORE_NAME = 'verified-assets';
const CACHE_NAME = 'brevitech-nullify-68m-v1';

interface CachedAssetRecord {
  id: string;
  sha256: string;
  byteLength: number;
  cachedAt: string;
  buffer: ArrayBuffer;
}

export interface AssetDownloadProgress {
  assetId: string;
  label: string;
  loadedBytes: number;
  totalBytes: number;
  fromCache: boolean;
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const view = new Uint8Array(hashBuffer);
  let hex = '';
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function readFromIndexedDb(id: string): Promise<CachedAssetRecord | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openAssetDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as CachedAssetRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function writeToIndexedDb(record: CachedAssetRecord): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openAssetDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function readFromCacheStorage(url: string): Promise<ArrayBuffer | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(url);
    if (!match) return null;
    return await match.arrayBuffer();
  } catch {
    return null;
  }
}

async function writeToCacheStorage(url: string, buffer: ArrayBuffer): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(CACHE_NAME);
    const response = new Response(buffer.slice(0), {
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    await cache.put(url, response);
  } catch {
    // Cache Storage quota errors should never crash offline-capable IndexedDB flow
  }
}

async function streamDownload(
  url: string,
  expectedBytes: number | undefined,
  onChunk: (loaded: number, total: number) => void,
): Promise<ArrayBuffer> {
  const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} (${response.statusText}) fetching ${url}`);
  }

  const headerLength = Number(response.headers.get('content-length') || 0);
  const totalBytes = headerLength > 0 ? headerLength : (expectedBytes ?? 0);

  if (!response.body) {
    const buf = await response.arrayBuffer();
    onChunk(buf.byteLength, totalBytes || buf.byteLength);
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onChunk(loaded, totalBytes || loaded);
    }
  }

  const combined = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined.buffer;
}

/**
 * Fetches a pinned model asset with local cache (IndexedDB + Cache Storage)
 * and mandatory SHA256 verification before returning the bytes.
 */
export async function loadVerifiedAsset(
  spec: ModelAssetSpec,
  onProgress?: (progress: AssetDownloadProgress) => void,
): Promise<{ buffer: ArrayBuffer; sha256: string; fromCache: boolean }> {
  // 1. Check IndexedDB verified cache
  const idbRecord = await readFromIndexedDb(spec.id).catch(() => null);
  if (idbRecord) {
    const actualHash = await sha256Hex(idbRecord.buffer);
    if (!spec.expectedSha256 || actualHash === spec.expectedSha256) {
      onProgress?.({
        assetId: spec.id,
        label: spec.label,
        loadedBytes: idbRecord.byteLength,
        totalBytes: idbRecord.byteLength,
        fromCache: true,
      });
      return { buffer: idbRecord.buffer, sha256: actualHash, fromCache: true };
    }
  }

  // 2. Check Cache Storage
  const csBuffer = await readFromCacheStorage(spec.url);
  if (csBuffer) {
    const actualHash = await sha256Hex(csBuffer);
    if (!spec.expectedSha256 || actualHash === spec.expectedSha256) {
      await writeToIndexedDb({
        id: spec.id,
        sha256: actualHash,
        byteLength: csBuffer.byteLength,
        cachedAt: new Date().toISOString(),
        buffer: csBuffer,
      }).catch(() => undefined);
      onProgress?.({
        assetId: spec.id,
        label: spec.label,
        loadedBytes: csBuffer.byteLength,
        totalBytes: csBuffer.byteLength,
        fromCache: true,
      });
      return { buffer: csBuffer, sha256: actualHash, fromCache: true };
    }
  }

  // 3. Download from primary mirror (brevitech/nullify-68m), fallback to upstream (rbsriram/nullify-68m)
  let buffer: ArrayBuffer;
  try {
    buffer = await streamDownload(spec.url, spec.expectedBytes, (loaded, total) => {
      onProgress?.({
        assetId: spec.id,
        label: spec.label,
        loadedBytes: loaded,
        totalBytes: total,
        fromCache: false,
      });
    });
  } catch (primaryErr) {
    try {
      buffer = await streamDownload(spec.fallbackUrl, spec.expectedBytes, (loaded, total) => {
        onProgress?.({
          assetId: spec.id,
          label: spec.label,
          loadedBytes: loaded,
          totalBytes: total,
          fromCache: false,
        });
      });
    } catch (fallbackErr) {
      const msg1 = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      const msg2 = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
      throw new Error(
        `Failed to download ${spec.label}. Primary: ${msg1}. Upstream fallback: ${msg2}`,
      );
    }
  }

  // 4. Mandatory SHA256 checksum verification
  const actualHash = await sha256Hex(buffer);
  if (spec.expectedSha256 && actualHash !== spec.expectedSha256) {
    throw new Error(
      `SHA256 verification failed for ${spec.label}. Expected ${spec.expectedSha256}, got ${actualHash}. Download rejected for safety.`,
    );
  }

  // 5. Persist verified asset locally for offline reuse
  await Promise.all([
    writeToIndexedDb({
      id: spec.id,
      sha256: actualHash,
      byteLength: buffer.byteLength,
      cachedAt: new Date().toISOString(),
      buffer,
    }).catch(() => undefined),
    writeToCacheStorage(spec.url, buffer),
  ]);

  return { buffer, sha256: actualHash, fromCache: false };
}

export async function clearCachedModelAssets(): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  }
  if (typeof caches !== 'undefined') {
    await caches.delete(CACHE_NAME).catch(() => false);
  }
}

export async function getCachedModelStatus(): Promise<{
  cached: boolean;
  totalBytes: number;
  cachedAt?: string;
}> {
  const onnxId = `nullify-68m-590bec9c38a70d7c581eeeb29381c334ce52c5f8-model.onnx`;
  const rec = await readFromIndexedDb(onnxId).catch(() => null);
  if (!rec) {
    return { cached: false, totalBytes: 0 };
  }
  return {
    cached: true,
    totalBytes: rec.byteLength,
    cachedAt: rec.cachedAt,
  };
}
