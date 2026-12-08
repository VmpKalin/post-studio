/**
 * Tiny promise RPC over postMessage with transferables.
 * Main thread: `new RpcClient(() => new Worker(...))`, then `client.call(method, payload, transfer)`.
 * Worker: `exposeRpc({ method: (payload) => ({ result, transfer }) })`.
 */

export interface RpcReply {
  result: unknown;
  transfer?: Transferable[];
}

export type RpcHandler = (payload: unknown) => RpcReply | Promise<RpcReply>;

interface RpcRequestMsg {
  id: number;
  method: string;
  payload: unknown;
}

interface RpcResponseMsg {
  id: number;
  result?: unknown;
  error?: string;
}

/** Worker side. The DOM lib types `self` as Window, so a narrow structural type is used instead. */
interface WorkerScope {
  addEventListener(type: 'message', cb: (e: MessageEvent<RpcRequestMsg>) => void): void;
  postMessage(msg: RpcResponseMsg, transfer: Transferable[]): void;
}

export function exposeRpc(handlers: Record<string, RpcHandler>): void {
  const scope = self as unknown as WorkerScope;
  scope.addEventListener('message', (e) => {
    const { id, method, payload } = e.data;
    const handler = handlers[method];
    if (!handler) {
      scope.postMessage({ id, error: `Unknown method ${method}` }, []);
      return;
    }
    Promise.resolve()
      .then(() => handler(payload))
      .then(
        (reply) => scope.postMessage({ id, result: reply.result }, reply.transfer ?? []),
        (err: unknown) =>
          scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) }, []),
      );
  });
}

export class RpcClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  /** Set when the worker failed to start or crashed; callers then fall back to sync code. */
  broken = false;

  constructor(private readonly factory: () => Worker) {}

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = this.factory();
    w.addEventListener('message', (e: MessageEvent<RpcResponseMsg>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.error !== undefined) p.reject(new Error(e.data.error));
      else p.resolve(e.data.result);
    });
    w.addEventListener('error', () => {
      this.broken = true;
      const err = new Error('Worker failed');
      this.pending.forEach((p) => p.reject(err));
      this.pending.clear();
      w.terminate();
      if (this.worker === w) this.worker = null;
    });
    this.worker = w;
    return w;
  }

  call<T>(method: string, payload: unknown, transfer: Transferable[] = []): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let w: Worker;
      try {
        w = this.ensure();
      } catch (err) {
        this.broken = true;
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      const id = this.nextId++;
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      const msg: RpcRequestMsg = { id, method, payload };
      w.postMessage(msg, transfer);
    });
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.forEach((p) => p.reject(new Error('Worker terminated')));
    this.pending.clear();
  }
}
