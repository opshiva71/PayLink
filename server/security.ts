import type { Config, RateLimits } from './config'

export type LimitGroup = keyof RateLimits

/** Fixed-window rate limiter, per client IP and group. In-memory: run a single instance (or add a shared limiter in front). */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>()
  private lastSweep = 0

  constructor(
    private readonly limits: RateLimits,
    private readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns seconds to wait when the client is over the limit, or 0 when the request is allowed. */
  check(ip: string, group: LimitGroup): number {
    const t = this.now()
    if (t - this.lastSweep > this.windowMs) {
      this.lastSweep = t
      for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k)
    }
    const key = `${group}:${ip}`
    const entry = this.hits.get(key)
    if (!entry || entry.resetAt <= t) {
      this.hits.set(key, { count: 1, resetAt: t + this.windowMs })
      return 0
    }
    entry.count++
    return entry.count > this.limits[group] ? Math.max(1, Math.ceil((entry.resetAt - t) / 1000)) : 0
  }
}

/** The client IP. X-Forwarded-For is only honoured when TRUST_PROXY=true (i.e. behind a proxy you control). */
export function clientIp(req: Request, config: Pick<Config, 'trustProxy'>, socketIp?: string): string {
  if (config.trustProxy) {
    const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    if (forwarded) return forwarded
  }
  return socketIp ?? 'unknown'
}

/** Exact-match CORS allowlist. Unlisted origins get no CORS headers, so browsers block them. */
export function corsHeaders(req: Request, config: Pick<Config, 'corsOrigins'>): Record<string, string> {
  const origin = req.headers.get('origin')?.replace(/\/+$/, '')
  if (!origin || !config.corsOrigins.includes(origin)) return {}
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    vary: 'Origin',
  }
}

export const API_SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
}

export const MAX_BODY_BYTES = 4096

/** Reads a small JSON object body. Returns an error string instead of throwing. */
export async function readJsonBody(req: Request): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; error: string; status: number }> {
  if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) {
    return { ok: false, error: 'Content-Type must be application/json', status: 415 }
  }
  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > MAX_BODY_BYTES) return { ok: false, error: 'Request body too large', status: 413 }
  const text = await req.text()
  if (text.length > MAX_BODY_BYTES) return { ok: false, error: 'Request body too large', status: 413 }
  try {
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: 'Body must be a JSON object', status: 400 }
    return { ok: true, body: parsed as Record<string, unknown> }
  } catch {
    return { ok: false, error: 'Body is not valid JSON', status: 400 }
  }
}

/** Structured one-line logs. Never log request bodies, signatures or secrets. */
export function log(level: 'info' | 'warn' | 'error', event: string, fields: Record<string, unknown> = {}): void {
  if (process.env.PAYLINK_LOG === 'silent') return
  const line = JSON.stringify({ t: new Date().toISOString(), level, event, ...fields })
  if (level === 'error') console.error(line)
  else console.log(line)
}
