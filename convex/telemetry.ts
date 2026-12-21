"use node";
// Sentry tracing and error capture. No-ops when SENTRY_DSN is not set.
type SentryLike = {
  init(o: object): void;
  startSpan<T>(o: { name: string; attributes?: Record<string, string> }, fn: () => Promise<T>): Promise<T>;
  captureException(e: unknown): string;
  flush(ms: number): Promise<boolean>;
};

let sentry: SentryLike | null | undefined;

async function load(): Promise<SentryLike | null> {
  if (sentry !== undefined) return sentry;
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return (sentry = null);
  const mod = (await import("@sentry/node")) as unknown as SentryLike;
  mod.init({ dsn, tracesSampleRate: 1.0, environment: process.env.SENTRY_ENVIRONMENT ?? "production" });
  return (sentry = mod);
}

export async function withSpan<T>(name: string, attrs: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  const s = await load();
  return s ? s.startSpan({ name, attributes: attrs }, fn) : fn();
}

export async function captureError(e: unknown): Promise<string | undefined> {
  const s = await load();
  if (!s) return undefined;
  const id = s.captureException(e);
  await s.flush(2000);
  return id;
}

export async function flush(): Promise<void> {
  const s = await load();
  if (s) await s.flush(2000);
}
