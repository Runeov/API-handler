/* eslint-disable */
import React, { useEffect, useMemo, useState } from "react";

/* =======================================================
   Minimal Noroff client (no JSON upload, login + API key)
   ======================================================= */

const NOROFF_BASE_URL =
  (globalThis as any)?.NOROFF_BASE_URL || "https://v2.api.noroff.dev";

type FetchOpts = {
  token?: string;
  apiKey?: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  params?: Record<string, string | number | boolean | null | undefined>;
  headers?: Record<string, string>;
};

function qs(params: FetchOpts["params"] = {}) {
  const s = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v != null)
      .map(([k, v]) => [k, String(v)])
  ).toString();
  return s ? `?${s}` : "";
}

async function noroffFetch<T = any>(path: string, opts: FetchOpts = {}): Promise<T> {
  const { token, apiKey, method = "GET", body, params, headers } = opts;
  const url = `${NOROFF_BASE_URL}${path}${qs(params)}`;
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(apiKey ? { "X-Noroff-API-Key": apiKey } : {}),
      ...(headers || {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const isJson = (res.headers.get("content-type") || "").includes("application/json");
  const payload = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    const e = new Error(`Noroff API ${res.status} ${res.statusText}`);
    (e as any).status = res.status;
    (e as any).payload = payload;
    throw e;
  }
  return payload as T;
}

/* ---------------------- Auth ---------------------- */

async function noroffLogin(params: { email: string; password: string }) {
  const payload = await noroffFetch("/auth/login", {
    method: "POST",
    body: params,
  });
  const data: any = (payload as any)?.data ?? payload;
  const token: string | null =
    data?.accessToken ||
    data?.token ||
    data?.access_token ||
    data?.session?.accessToken ||
    null;
  const user = data?.user || data?.profile || null;
  return { token, user, raw: payload };
}

async function createNoroffApiKey(token: string) {
  const payload = await noroffFetch("/auth/create-api-key", {
    method: "POST",
    token,
  });
  const data: any = (payload as any)?.data ?? payload;
  const apiKey: string | null = data?.key || data?.apiKey || data?.value || data?.token || null;
  return { apiKey, raw: payload };
}

/* ---------------------- Data ---------------------- */

type Venue = {
  id: string;
  name: string;
  price?: number;
  location?: {
    address?: string;
    city?: string;
    country?: string;
    lat?: number;
    lon?: number;
    lng?: number;
  };
};

type Booking = {
  id: string;
  venueId?: string;
  venue?: { id?: string };
  dateFrom?: string;
  dateTo?: string;
};

type VenuesResponse = { data: Venue[]; meta?: { isLastPage?: boolean } };
type BookingsResponse = { data: Booking[]; meta?: { isLastPage?: boolean } };

async function getVenues(params: {
  page?: number;
  limit?: number;
  includeOwner?: boolean;
  includeBookings?: boolean;
  sort?: string;
  sortOrder?: "asc" | "desc";
}) {
  const { page = 1, limit = 100, includeOwner, includeBookings, sort, sortOrder } = params || {};
  return noroffFetch<VenuesResponse>("/holidaze/venues", {
    params: {
      page,
      limit,
      ...(includeOwner ? { _owner: true } : {}),
      ...(includeBookings ? { _bookings: true } : {}),
      sort,
      sortOrder,
    },
  });
}

async function getBookings(params: {
  token: string;
  apiKey: string;
  page?: number;
  limit?: number;
  includeVenue?: boolean;
  includeCustomer?: boolean;
  sort?: string;
  sortOrder?: "asc" | "desc";
}) {
  const {
    token,
    apiKey,
    page = 1,
    limit = 100,
    includeVenue,
    includeCustomer,
    sort,
    sortOrder,
  } = params;
  return noroffFetch<BookingsResponse>("/holidaze/bookings", {
    token,
    apiKey,
    params: {
      page,
      limit,
      ...(includeVenue ? { _venue: true } : {}),
      ...(includeCustomer ? { _customer: true } : {}),
      sort,
      sortOrder,
    },
  });
}

async function getAllPages<T extends { data: any[]; meta?: { isLastPage?: boolean } }>(
  fetchPage: (page: number) => Promise<T>,
  startPage = 1,
) {
  let p = startPage;
  const out: any[] = [];
  // loop until meta.isLastPage
  // if API ever omits meta, we bail when a page returns empty
  // (keeps this robust to small API shape changes)
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const res = await fetchPage(p);
    const rows = Array.isArray(res?.data) ? res.data : [];
    out.push(...rows);
    if (res?.meta?.isLastPage || rows.length === 0) break;
    p += 1;
  }
  return out;
}

/* ---------------------- Aggregation ---------------------- */

export type VenueAggregate = {
  venueId: string;
  venueName: string;
  price?: number;
  location?: Venue["location"];
  totalBookingsSince2024: number;
  totalRevenueSince2024: number;
};

function diffNights(a?: string, b?: string) {
  if (!a || !b) return 0;
  const A = new Date(a);
  const B = new Date(b);
  const ms = +B - +A;
  return !Number.isFinite(ms) || ms <= 0 ? 0 : Math.ceil(ms / 86400000);
}

function aggregateHolidaze({
  venues,
  bookings,
  sinceISO = "2024-01-01",
}: {
  venues: Venue[];
  bookings: Booking[];
  sinceISO: string;
}): VenueAggregate[] {
  const since = new Date(`${sinceISO}T00:00:00Z`);
  const vMap = new Map<string, Venue>(venues.map((v) => [v.id, v]));
  const agg = new Map<string, VenueAggregate>(
    venues.map((v) => [
      v.id,
      {
        venueId: v.id,
        venueName: v.name,
        price: v.price,
        location: v.location,
        totalBookingsSince2024: 0,
        totalRevenueSince2024: 0,
      },
    ]),
  );

  for (const b of bookings) {
    const venueId = b?.venue?.id || b?.venueId || "";
    if (!venueId) continue;
    const v = vMap.get(venueId);
    if (!v) continue;
    if (!b.dateFrom || !b.dateTo) continue;

    const to = new Date(b.dateTo);
    if (Number.isNaN(+to) || to < since) continue;

    const nights = diffNights(b.dateFrom, b.dateTo);
    const rev = (v.price || 0) * nights;
    const cur = agg.get(venueId)!;
    cur.totalBookingsSince2024 += 1;
    cur.totalRevenueSince2024 += rev;
  }

  return Array.from(agg.values()).sort(
    (a, b) =>
      b.totalRevenueSince2024 - a.totalRevenueSince2024 ||
      b.totalBookingsSince2024 - a.totalBookingsSince2024,
  );
}

/* ---------------------- UI Bits ---------------------- */

function Navbar() {
  return (
    <nav
      className="sticky top-0 z-50 text-white"
      style={{
        backgroundImage:
          "linear-gradient(rgba(0,0,0,.25),rgba(0,0,0,.25)), url('/images/Clouds_navbar.png')",
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      <div className="max-w-6xl mx-auto px-4 h-14 flex items-center">
        <div className="font-extrabold tracking-tight">Noroff API Dashboard</div>
      </div>
    </nav>
  );
}

function KPI({ title, value }: { title: string; value: React.ReactNode }) {
  return (
    <div className="p-4 rounded-2xl border bg-white shadow-sm">
      <div className="text-xs text-gray-500">{title}</div>
      <div className="text-xl font-semibold">{value}</div>
    </div>
  );
}

function Summary({ aggregates }: { aggregates: VenueAggregate[] }) {
  const totalBookings = aggregates.reduce((s, a) => s + a.totalBookingsSince2024, 0);
  const totalRevenue = aggregates.reduce((s, a) => s + a.totalRevenueSince2024, 0);
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6">
      <KPI title="Venues" value={aggregates.length} />
      <KPI title="Bookings (since 2024)" value={totalBookings} />
      <KPI title="Revenue" value={totalRevenue.toLocaleString()} />
      <KPI title="Top Venue" value={aggregates[0]?.venueName || "—"} />
    </div>
  );
}

function fmtLocation(loc?: Venue["location"]) {
  if (!loc) return "";
  const parts = [loc.address, loc.city, loc.country].filter(Boolean);
  return parts.join(", ");
}

function VenuesTable({ aggregates }: { aggregates: VenueAggregate[] }) {
  return (
    <div className="overflow-x-auto border rounded-2xl bg-white mt-4">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50">
          <tr>
            <th className="text-left px-3 py-2">Venue</th>
            <th className="text-left px-3 py-2">Location</th>
            <th className="text-right px-3 py-2">Price/night</th>
            <th className="text-right px-3 py-2">Bookings</th>
            <th className="text-right px-3 py-2">Revenue</th>
          </tr>
        </thead>
        <tbody>
          {aggregates.map((r) => (
            <tr key={r.venueId} className="odd:bg-white even:bg-gray-50">
              <td className="px-3 py-2 font-medium">{r.venueName}</td>
              <td className="px-3 py-2 text-gray-600">{fmtLocation(r.location)}</td>
              <td className="px-3 py-2 text-right">{Number(r.price || 0).toLocaleString()}</td>
              <td className="px-3 py-2 text-right">{r.totalBookingsSince2024}</td>
              <td className="px-3 py-2 text-right">{r.totalRevenueSince2024.toLocaleString()}</td>
            </tr>
          ))}
          {aggregates.length === 0 && (
            <tr>
              <td className="px-3 py-6 text-center text-gray-500" colSpan={5}>
                No data yet. Login and press “Refresh from API”.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------- Login Panel ---------------------- */

function LoginPanel({
  token,
  setToken,
  apiKey,
  setApiKey,
  sinceISO,
  setSinceISO,
  onRefresh,
  loading,
}: {
  token: string;
  setToken: (s: string) => void;
  apiKey: string;
  setApiKey: (s: string) => void;
  sinceISO: string;
  setSinceISO: (s: string) => void;
  onRefresh: () => void;
  loading: boolean;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function handleLogin() {
    try {
      const { token: tkn } = await noroffLogin({ email, password });
      if (!tkn) throw new Error("Login succeeded but no access token returned.");
      setToken(tkn);
      try {
        localStorage.setItem("token", JSON.stringify(tkn));
      } catch {}
      alert("Login OK");
    } catch (e: any) {
      alert(e?.message || "Login failed");
    }
  }

  async function handleCreateKey() {
    try {
      if (!token) throw new Error("Login first to create an API key.");
      const { apiKey: key } = await createNoroffApiKey(token);
      if (!key) throw new Error("API key endpoint responded but no key was returned.");
      setApiKey(key);
      try {
        localStorage.setItem("apiKey", JSON.stringify(key));
      } catch {}
      alert("API key created");
    } catch (e: any) {
      alert(e?.message || "Failed to create API key");
    }
  }

  function handleLogout() {
    setToken("");
    setApiKey("");
    try {
      localStorage.removeItem("token");
      localStorage.removeItem("apiKey");
    } catch {}
  }

  return (
    <div className="grid md:grid-cols-3 gap-3">
      <div className="p-3 border rounded-lg bg-white">
        <label className="text-xs font-medium">Email</label>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@example.com"
          className="mt-1 w-full border rounded px-2 py-1"
          autoComplete="email"
        />
      </div>
      <div className="p-3 border rounded-lg bg-white">
        <label className="text-xs font-medium">Password</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          className="mt-1 w-full border rounded px-2 py-1"
          autoComplete="current-password"
        />
      </div>
      <div className="p-3 border rounded-lg bg-white">
        <label className="text-xs font-medium">Since date</label>
        <input
          type="date"
          value={sinceISO}
          onChange={(e) => setSinceISO(e.target.value)}
          className="mt-1 w-full border rounded px-2 py-1"
        />
      </div>

      <div className="md:col-span-3 flex flex-wrap items-center gap-2">
        <button
          onClick={handleLogin}
          disabled={loading}
          className="px-3 py-2 rounded bg-gray-900 text-white hover:opacity-90 disabled:opacity-60"
        >
          {loading ? "Loading…" : "Login"}
        </button>
        <button
          onClick={handleCreateKey}
          disabled={loading || !token}
          className="px-3 py-2 rounded bg-gray-200 hover:bg-gray-300 disabled:opacity-60"
          title={!token ? "Login first" : ""}
        >
          Create API Key
        </button>
        <button
          onClick={onRefresh}
          disabled={loading /* venues public; bookings require auth */}
          className="px-3 py-2 rounded bg-[color:var(--color-brand-600)] text-white hover:opacity-95 disabled:opacity-60"
        >
          {loading ? "Refreshing…" : "Refresh from API"}
        </button>
        <button onClick={handleLogout} className="px-3 py-2 rounded bg-white border hover:bg-gray-50">
          Logout
        </button>
      </div>

      <div className="md:col-span-3 grid md:grid-cols-2 gap-3">
        <div className="p-3 border rounded-lg bg-white">
          <label className="text-xs font-medium">Access Token (stored)</label>
          <input
            value={token || ""}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Bearer token"
            className="mt-1 w-full border rounded px-2 py-1"
          />
        </div>
        <div className="p-3 border rounded-lg bg-white">
          <label className="text-xs font-medium">API Key (stored)</label>
          <input
            value={apiKey || ""}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="X-Noroff-API-Key"
            className="mt-1 w-full border rounded px-2 py-1"
          />
        </div>
      </div>
    </div>
  );
}

/* ---------------------- Page ---------------------- */

export default function NoroffApiDashboard() {
  const [token, setToken] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>("");
  const [sinceISO, setSinceISO] = useState<string>("2024-01-01");
  const [venues, setVenues] = useState<Venue[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");

  // load stored creds
  useEffect(() => {
    try {
      const t = JSON.parse(localStorage.getItem("token") || "null");
      const k = JSON.parse(localStorage.getItem("apiKey") || "null");
      if (t) setToken(t);
      if (k) setApiKey(k);
    } catch {}
  }, []);

  async function refreshFromAPI() {
    setError("");
    setLoading(true);
    try {
      const venuesAll = await getAllPages((page) => getVenues({ page, limit: 100 }), 1);
      let bookingsAll: Booking[] = [];
      if (token && apiKey) {
        bookingsAll = await getAllPages(
          (page) => getBookings({ token, apiKey, page, limit: 100, includeVenue: true }),
          1,
        );
      }
      setVenues(venuesAll as Venue[]);
      setBookings(bookingsAll as Booking[]);
    } catch (e: any) {
      setError(e?.message || "Failed to load from API");
    } finally {
      setLoading(false);
    }
  }

  const aggregates = useMemo(
    () => aggregateHolidaze({ venues, bookings, sinceISO }),
    [venues, bookings, sinceISO],
  );

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-6">
        <section className="space-y-4">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">Holidaze — API Dashboard</h1>
            <span className="text-xs px-2 py-1 rounded-full bg-black/5 border">API mode</span>
          </div>
          <p className="text-sm text-gray-600">
            Login, create an API key, then refresh. Revenue = price/night × nights.
          </p>

          <LoginPanel
            token={token}
            setToken={setToken}
            apiKey={apiKey}
            setApiKey={setApiKey}
            sinceISO={sinceISO}
            setSinceISO={setSinceISO}
            onRefresh={refreshFromAPI}
            loading={loading}
          />

          {loading && <div className="text-sm text-gray-600">Loading…</div>}
          {error && <div className="text-sm text-red-600">{error}</div>}
        </section>

        <section>
          <Summary aggregates={aggregates} />
          <VenuesTable aggregates={aggregates} />
        </section>

        <footer className="text-xs text-gray-500">
          <p>
            Uses React + Tailwind. Background image:
            <code> /images/Clouds_navbar.png</code>.
          </p>
        </footer>
      </main>
    </div>
  );
}
