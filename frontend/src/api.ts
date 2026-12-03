const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000/api/v1").replace(/\/$/, "");

export type Page<T> = {
  total: number;
  limit: number;
  offset: number;
  items: T[];
};

export type Satellite = {
  norad_cat_id: number;
  international_designator: string | null;
  object_name: string | null;
  object_type: string | null;
  country: string | null;
  launch_date: string | null;
  launch_site: string | null;
  decay_date: string | null;
  period_minutes: number | null;
  inclination_deg: number | null;
  apogee_km: number | null;
  perigee_km: number | null;
  rcs_size: string | null;
  current_status: string | null;
  fetched_at: string;
};

export type DecayEvent = {
  norad_cat_id: number;
  decay_epoch: string;
  object_name: string | null;
  country: string | null;
  source: string | null;
  msg_epoch: string | null;
};

export type YearCount = { year: number; count: number };
export type CountryCount = { country: string; count: number };
export type SyncFeed = {
  feed_name: string;
  last_success_at: string | null;
  watermark: string | null;
  records_received: number;
  last_error: string | null;
};

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      // Keep the HTTP status when the server does not return JSON.
    }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}
