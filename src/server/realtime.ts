/**
 * Live updates over Server-Sent Events.
 *
 * Instead of pushing payloads we push a tiny "something changed" signal; the browser then refetches
 * through the normal, permission-checked API. The server compares a cheap fingerprint every couple
 * of seconds, so this needs no shared memory between server instances (it works behind a load balancer).
 * Connections recycle every few minutes; `EventSource` reconnects by itself.
 */
export function sseResponse(req: Request, getVersion: () => Promise<string>, opts: { intervalMs?: number; maxLifetimeMs?: number } = {}) {
  const enc = new TextEncoder();
  const intervalMs = opts.intervalMs ?? 2000;
  let timer: ReturnType<typeof setInterval> | undefined;
  let killer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let ctl: ReadableStreamDefaultController<Uint8Array> | undefined;

  const stop = () => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    clearTimeout(killer);
    try { ctl?.close(); } catch { /* already closed */ }
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      ctl = controller;
      const send = (chunk: string) => { try { controller.enqueue(enc.encode(chunk)); } catch { stop(); } };
      let last: string | undefined;
      let busy = false;
      const tick = async () => {
        if (closed || busy) return;
        busy = true;
        try {
          const v = await getVersion();
          if (v !== last) { last = v; send(`event: changed\ndata: ${JSON.stringify(v)}\n\n`); } else send(": ping\n\n");
        } catch { stop(); } finally { busy = false; }
      };
      req.signal.addEventListener("abort", stop);
      send("retry: 2000\n\n");
      await tick();
      if (!closed) {
        timer = setInterval(tick, intervalMs);
        killer = setTimeout(stop, opts.maxLifetimeMs ?? 4 * 60_000);
      }
    },
    cancel: stop,
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
