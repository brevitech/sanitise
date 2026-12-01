import type {
  ExecutionBackend,
  RawSpan,
  WorkerProgressMessage,
} from '../types/sanitise';

export interface DetectResponse {
  spans: RawSpan[];
  backend: ExecutionBackend;
  onnxSha256: string;
  fallbackReason?: string;
}

export interface PreloadResponse {
  backend: ExecutionBackend;
  onnxSha256: string;
  fallbackReason?: string;
}

type PendingResolver = {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  onProgress?: (progress: WorkerProgressMessage) => void;
};

class NullifyWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingResolver>();

  private getWorker(): Worker {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('../workers/nullify.worker.ts', import.meta.url), {
      type: 'module',
    });

    this.worker.addEventListener('message', (event: MessageEvent) => {
      const msg = event.data as
        | ({ id: number; type: 'progress' } & WorkerProgressMessage)
        | { id: number; type: 'ready'; backend: ExecutionBackend; onnxSha256: string; fallbackReason?: string }
        | { id: number; type: 'result'; spans: RawSpan[]; backend: ExecutionBackend; onnxSha256: string; fallbackReason?: string }
        | { id: number; type: 'error'; message: string };

      const entry = this.pending.get(msg.id);
      if (!entry) return;

      if (msg.type === 'progress') {
        entry.onProgress?.(msg);
        return;
      }

      this.pending.delete(msg.id);
      if (msg.type === 'error') {
        entry.reject(new Error(msg.message));
      } else {
        entry.resolve(msg);
      }
    });

    this.worker.addEventListener('error', (event) => {
      for (const [, entry] of this.pending) {
        entry.reject(new Error(event.message || 'Nullify Web Worker crashed unexpectedly.'));
      }
      this.pending.clear();
      this.worker?.terminate();
      this.worker = null;
    });

    return this.worker;
  }

  preload(
    preferredBackend: ExecutionBackend,
    onProgress?: (progress: WorkerProgressMessage) => void,
  ): Promise<PreloadResponse> {
    const id = this.nextId++;
    const worker = this.getWorker();
    return new Promise<PreloadResponse>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress,
      });
      worker.postMessage({ id, type: 'preload', preferredBackend });
    });
  }

  detect(
    text: string,
    preferredBackend: ExecutionBackend,
    onProgress?: (progress: WorkerProgressMessage) => void,
  ): Promise<DetectResponse> {
    const id = this.nextId++;
    const worker = this.getWorker();
    return new Promise<DetectResponse>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress,
      });
      worker.postMessage({ id, type: 'detect', text, preferredBackend });
    });
  }
}

export const nullifyClient = new NullifyWorkerClient();

export async function probeWebGpuAvailability(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}
