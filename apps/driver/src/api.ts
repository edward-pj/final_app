import AsyncStorage from "@react-native-async-storage/async-storage";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
if (!BASE) console.warn("EXPO_PUBLIC_BACKEND_URL not set");

const TOKEN_KEY = "qs_token";

export async function saveToken(t: string) {
  await AsyncStorage.setItem(TOKEN_KEY, t);
}
export async function getToken() {
  return AsyncStorage.getItem(TOKEN_KEY);
}
export async function clearToken() {
  await AsyncStorage.removeItem(TOKEN_KEY);
}

export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: any; auth?: boolean } = {}
): Promise<T> {
  const { method = "GET", body, auth = true } = opts;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth) {
    const t = await getToken();
    if (t) headers.Authorization = `Bearer ${t}`;
  }
  // Auth + health are shared across both apps; everything else lives under /api/driver.
  const isShared = path.startsWith("/auth/") || path === "/auth" || path.startsWith("/health");
  const url = `${BASE}/api${isShared ? "" : "/driver"}${path}`;
  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const msg = data?.detail || data?.message || `HTTP ${res.status}`;
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return data as T;
}

// Typed helpers
export const auth = {
  requestOtp: (phone: string) =>
    api("/auth/send-otp", { method: "POST", body: { phone, country_code: "+1" }, auth: false }),
  verifyOtp: (phone: string, code: string) =>
    api<{
      token: string;
      user: { id: string; phone: string; roles: string[]; profile_worker?: { kyc_status?: string } | null };
      principal: any;
      is_new: boolean;
    }>("/auth/verify-otp", {
      method: "POST",
      body: { phone, country_code: "+1", otp: code, role: "worker", accepted_terms: true },
      auth: false,
    }),
  me: () => api<any>("/auth/me"),
};

export const kyc = {
  submit: (payload: { full_name: string; id_doc_base64: string; selfie_base64: string; bank_last4?: string }) =>
    api("/kyc/submit", { method: "POST", body: payload }),
};

export const dashboard = {
  setPresence: (online: boolean, lat?: number, lon?: number) =>
    api("/presence", { method: "POST", body: { online, lat, lon } }),
  offers: (lat: number, lon: number) => api<{ offers: any[]; hint?: string }>(`/offers?lat=${lat}&lon=${lon}`),
  heatmap: (lat: number, lon: number) => api<{ zones: any[] }>(`/heatmap?lat=${lat}&lon=${lon}`),
  accept: (task_id: string) => api<{ task: any }>("/offers/accept", { method: "POST", body: { task_id } }),
  reject: (task_id: string) => api("/offers/reject", { method: "POST", body: { task_id } }),
  activeTask: () => api<{ task: any }>("/tasks/active"),
};

export const task = {
  get: (id: string) => api<any>(`/tasks/${id}`),
  checkin: (task_id: string, lat: number, lon: number) =>
    api("/tasks/checkin", { method: "POST", body: { task_id, lat, lon } }),
  proof: (task_id: string, photo_base64: string, lat: number, lon: number, kind: string) =>
    api<{ deduction_pct: number; next_proof_due: string }>("/tasks/proof", {
      method: "POST",
      body: { task_id, photo_base64, lat, lon, kind },
    }),
  comeNow: (task_id: string) => api("/tasks/notify-user-approaching", { method: "POST", body: { task_id } }),
  handoff: (task_id: string, qr_payload: string) =>
    api<{ earning: any }>("/tasks/handoff", { method: "POST", body: { task_id, qr_payload } }),
  noShow: (task_id: string, photo_base64: string, lat: number, lon: number) =>
    api("/tasks/no-show", { method: "POST", body: { task_id, photo_base64, lat, lon, kind: "no_show" } }),
};

export const earnings = {
  summary: () => api<any>("/earnings/summary"),
  log: () => api<{ items: any[] }>("/earnings/log"),
  penalties: () => api<{ items: any[] }>("/penalties"),
  cashout: () => api<{ amount: number }>("/payouts/cashout", { method: "POST" }),
  history: () => api<{ items: any[] }>("/history"),
};

export const support = {
  notifications: () => api<{ items: any[] }>("/notifications"),
  readAll: () => api("/notifications/read-all", { method: "POST" }),
  disputes: () => api<{ items: any[] }>("/disputes"),
  createDispute: (subject: string, description: string, related_id?: string) =>
    api("/disputes", { method: "POST", body: { subject, description, related_id } }),
  sos: (lat: number, lon: number) => api("/sos", { method: "POST", body: { lat, lon } }),
};
