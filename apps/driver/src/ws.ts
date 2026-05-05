/**
 * Lightweight WebSocket client.
 * - Auto-reconnects with capped exponential backoff
 * - Survives token rotation: caller passes a token getter, not a token
 * - One subscription per event type via on()
 *
 * Usage:
 *   const ws = openWS(getToken);
 *   const off = ws.on("new_offer", payload => { ... });
 *   // later: off()  // unsubscribe
 *   ws.close();      // tear down for sign-out
 */
const RAW = process.env.EXPO_PUBLIC_BACKEND_URL ?? "";
const WS_BASE = RAW.replace(/^http/, "ws"); // http→ws, https→wss

type Handler = (data: any) => void;

export function openWS(getToken: () => Promise<string | null>) {
  let socket: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  const handlers = new Map<string, Set<Handler>>();

  const dispatch = (raw: string) => {
    let msg: any;
    try { msg = JSON.parse(raw); } catch { return; }
    const set = handlers.get(msg.type);
    if (!set) return;
    set.forEach(h => {
      try { h(msg.data); } catch (e) { console.warn("[ws] handler threw", e); }
    });
  };

  const connect = async () => {
    if (stopped) return;
    const token = await getToken();
    if (!token) {
      // No token yet — try again in a bit. Caller will reopen after login.
      setTimeout(connect, 2000);
      return;
    }
    const url = `${WS_BASE}/ws?token=${encodeURIComponent(token)}`;
    socket = new WebSocket(url);
    socket.onopen = () => {
      attempt = 0;
      console.log("[ws] open");
    };
    socket.onmessage = (e) => dispatch(typeof e.data === "string" ? e.data : "");
    socket.onerror = (e) => console.warn("[ws] error", (e as any)?.message ?? e);
    socket.onclose = () => {
      socket = null;
      if (stopped) return;
      // 250ms, 500, 1000, 2000, 4000, capped at 8000
      const delay = Math.min(8000, 250 * 2 ** attempt++);
      console.log(`[ws] closed, retry in ${delay}ms`);
      setTimeout(connect, delay);
    };
  };

  connect();

  return {
    on(event: string, fn: Handler) {
      let set = handlers.get(event);
      if (!set) {
        set = new Set();
        handlers.set(event, set);
      }
      set.add(fn);
      return () => set!.delete(fn);
    },
    close() {
      stopped = true;
      socket?.close();
    },
  };
}

export type WSClient = ReturnType<typeof openWS>;
