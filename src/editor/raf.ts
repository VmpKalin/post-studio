/** Run `fn` at most once per animation frame (latest call wins). */
export function rafThrottle(fn: () => void): (() => void) & { cancel(): void; flush(): void } {
  let id = 0;
  const raf =
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number;
  const caf =
    typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : (h: number) => clearTimeout(h);
  const run = () => {
    id = 0;
    fn();
  };
  const call = (() => {
    if (!id) id = raf(run);
  }) as (() => void) & { cancel(): void; flush(): void };
  call.cancel = () => {
    if (id) caf(id);
    id = 0;
  };
  call.flush = () => {
    if (!id) return;
    caf(id);
    run();
  };
  return call;
}
