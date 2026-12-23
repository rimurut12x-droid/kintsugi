// Error signatures from V8 stacks, test-runner output and Sentry events.

export type Frame = { file: string; fn: string | null; line: number | null };
export type ErrorSig = { type: string; message: string; frames: Frame[] };

// Path segments that usually start the repo-relative part of an absolute path.
const ROOTS = new Set(["src", "lib", "test", "tests", "__tests__", "packages", "bin", "source"]);

export function normPath(p: string): string {
  const s = p
    .replace(/^file:\/\//, "")
    .replace(/^webpack:\/\/\/?/, "")
    .replace(/^https?:\/\/[^/]+/, "") // browser frames: page URL -> path
    .replace(/[?#].*/, "")
    .replace(/\\/g, "/")
    .replace(/^(\.\.?\/)+/, ""); // source-map sources: ../../src/x.ts
  if (!s.startsWith("/")) return s;
  const parts = s.split("/").filter(Boolean);
  const nm = parts.lastIndexOf("node_modules");
  if (nm >= 0) return parts.slice(nm).join("/");
  const i = parts.findIndex((x, k) => ROOTS.has(x) && k < parts.length - 1);
  return i >= 0 ? parts.slice(i).join("/") : parts.slice(-1).join("/");
}

const V8_FN = /^\s*at\s+(?:async\s+)?(.+?)\s+\((.+?):(\d+):\d+\)\s*$/;
const V8_BARE = /^\s*at\s+(?:async\s+)?([^:]+):(\d+):\d+\s*$/;
const VITEST = /^\s*❯\s+(?:(\S+)\s+)?(\S+?):(\d+):\d+\s*$/;
const HEAD = /^([A-Z][A-Za-z0-9_]*(?:Error|Exception)|Error):\s?(.*)$/;

function frameFrom(line: string): Frame | null {
  let m = V8_FN.exec(line);
  if (m) return { file: normPath(m[2]), fn: cleanFn(m[1]), line: Number(m[3]) };
  m = V8_BARE.exec(line);
  if (m) return { file: normPath(m[1]), fn: null, line: Number(m[2]) };
  m = VITEST.exec(line);
  if (m) return { file: normPath(m[2]), fn: m[1] ? cleanFn(m[1]) : null, line: Number(m[3]) };
  return null;
}

function cleanFn(fn: string): string | null {
  const f = fn.replace(/^Object\.<anonymous>$/, "").replace(/^new\s+/, "").trim();
  return f && f !== "<anonymous>" ? f : null;
}

export function parseFrames(text: string): Frame[] {
  return text
    .split("\n")
    .map(frameFrom)
    .filter((f): f is Frame => f !== null && !f.file.includes("<anonymous>"));
}

export function parseStack(text: string): ErrorSig | null {
  const lines = text.split("\n");
  const i = lines.findIndex((l) => HEAD.test(l.trim()));
  if (i < 0) return null;
  const m = HEAD.exec(lines[i].trim())!;
  const frames = parseFrames(lines.slice(i + 1).join("\n"));
  if (frames.length === 0) return null;
  return { type: m[1], message: m[2], frames };
}

type SentryFrame = { filename?: string; absPath?: string; function?: string | null; lineNo?: number | null; inApp?: boolean };

export function fromSentryEvent(evt: unknown): ErrorSig | null {
  const entries = (evt as { entries?: { type: string; data?: { values?: unknown[] } }[] } | null)?.entries;
  const exc = entries?.find((e) => e.type === "exception")?.data?.values;
  if (!exc || exc.length === 0) return null;
  const last = exc[exc.length - 1] as { type?: string; value?: string; stacktrace?: { frames?: SentryFrame[] } };
  if (!last.type) return null;
  const frames = (last.stacktrace?.frames ?? [])
    .filter((f) => f.inApp !== false)
    .reverse()
    .map((f) => ({ file: normPath(f.filename ?? f.absPath ?? ""), fn: f.function ?? null, line: f.lineNo ?? null }))
    .filter((f) => f.file !== "");
  return { type: last.type, message: last.value ?? "", frames };
}

function isRepoFile(file: string): boolean {
  if (/^[<[]/.test(file) || !/\.[A-Za-z0-9]+$/.test(file)) return false; // <anonymous>, [native code]
  return !file.startsWith("node_modules/") && !file.startsWith("node:") && !file.includes("/node_modules/");
}

export function topRepoFrame(sig: ErrorSig): Frame | null {
  return sig.frames.find((f) => isRepoFile(f.file)) ?? null;
}

function sameFile(a: string, b: string): boolean {
  return a === b || a.endsWith("/" + b) || b.endsWith("/" + a);
}

export function reproMatches(want: ErrorSig, testOutput: string): boolean {
  const top = topRepoFrame(want);
  if (!top) return false;
  const type = want.type.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!new RegExp(`(^|[^A-Za-z0-9_])${type}\\b`, "m").test(testOutput)) return false;
  const fn = top.fn === null ? null : baseName(top.fn);
  return parseFrames(testOutput).some((f) => sameFile(f.file, top.file) && (fn === null || (f.fn !== null && baseName(f.fn) === fn)));
}

// "Object.createSymlinkSync", "async Function.bestBy [as pick]" -> "createSymlinkSync" / "bestBy":
// V8 names a frame after the receiver it was called through, which differs between callers.
function baseName(fn: string): string {
  let s = fn.startsWith("async ") ? fn.slice(6) : fn;
  const asIdx = s.lastIndexOf(" [as ");
  if (asIdx !== -1 && s.endsWith("]")) {
    s = s.slice(0, asIdx);
  }
  return s.slice(s.lastIndexOf(".") + 1);
}
