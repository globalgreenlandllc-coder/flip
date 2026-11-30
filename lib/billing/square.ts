/**
 * Square (2026-11-30, the owner's choice: Stripe first, Square later). Nothing is sold through Square yet. This only
 * says whether a Square access token is set on the project and whether Square accepts it: one read-only call that
 * lists the business's locations. The token lives only in the project's settings (SQUARE_ACCESS_TOKEN), never in the
 * database and never on a page.
 *
 * Square's tokens do not say which environment they are for, so the project says it: SQUARE_ENVIRONMENT is
 * "production" (the default) or "sandbox". SQUARE_API_BASE is for tests alone and is honoured only for an address on
 * this machine (http://127.0.0.1:port), as with Stripe's.
 */

export interface SquareConfig {
  token: string;
  environment: "production" | "sandbox";
  base: string;
  /** A stand-in on this machine, for tests. */
  standIn: boolean;
  baseIgnored: boolean;
}

const BASES = { production: "https://connect.squareup.com", sandbox: "https://connect.squareupsandbox.com" } as const;

export function squareConfig(env: Record<string, string | undefined> = process.env): SquareConfig | null {
  const token = env.SQUARE_ACCESS_TOKEN?.trim();
  if (!token) return null;
  const environment = env.SQUARE_ENVIRONMENT?.trim().toLowerCase() === "sandbox" ? "sandbox" : "production";
  const asked = env.SQUARE_API_BASE?.trim();
  if (asked) {
    try {
      const u = new URL(asked);
      if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost") && u.port && environment === "sandbox") return { token, environment, base: u.origin, standIn: true, baseIgnored: false };
    } catch {
      /* ignored */
    }
    return { token, environment, base: BASES[environment], standIn: false, baseIgnored: true };
  }
  return { token, environment, base: BASES[environment], standIn: false, baseIgnored: false };
}

export type SquareCheck = { ok: true; business: string | null; locations: number } | { ok: false; message: string };

/** One read-only call: the locations of the business the token belongs to. */
export async function checkSquare(config: SquareConfig, fetchImpl: typeof fetch = fetch): Promise<SquareCheck> {
  let res: Response;
  try {
    res = await fetchImpl(`${config.base}/v2/locations`, { headers: { authorization: `Bearer ${config.token}`, accept: "application/json" }, signal: AbortSignal.timeout(8_000), cache: "no-store" });
  } catch {
    return { ok: false, message: "Square could not be reached." };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const first = (body as { errors?: { detail?: unknown; code?: unknown }[] } | null)?.errors?.[0];
    const said = typeof first?.detail === "string" ? first.detail : typeof first?.code === "string" ? first.code : `HTTP ${res.status}`;
    return { ok: false, message: res.status === 401 ? `Square did not accept the access token (${config.environment}). ${String(said).slice(0, 160)}` : `Square answered: ${String(said).slice(0, 200)}` };
  }
  const locations = ((body as { locations?: { business_name?: unknown; name?: unknown }[] } | null)?.locations ?? []).filter(Boolean);
  const name = locations.map((l) => (typeof l.business_name === "string" && l.business_name ? l.business_name : typeof l.name === "string" ? l.name : null)).find(Boolean) ?? null;
  return { ok: true, business: name, locations: locations.length };
}
