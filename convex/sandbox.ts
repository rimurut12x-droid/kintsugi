"use node";
// All Daytona SDK calls live in this file.
import { Daytona } from "@daytona/sdk";

export type Box = { id: string };
export type ExecResult = { exitCode: number | null; output: string; timedOut: boolean };

type Handle = {
  id: string;
  process: { executeCommand(cmd: string, cwd?: string, env?: Record<string, string>, timeout?: number): Promise<{ exitCode: number; result: string }> };
  delete(timeout?: number, wait?: boolean): Promise<void>;
};

const open = new Map<string, Handle>();
let client: Daytona | null = null;

function daytona(): Daytona {
  if (!client) {
    const apiKey = process.env.DAYTONA_API_KEY;
    if (!apiKey) throw new Error("DAYTONA_API_KEY is not set");
    client = new Daytona({ apiKey });
  }
  return client;
}

export async function openBox(): Promise<Box> {
  const sb = (await daytona().v0.create(
    { language: "typescript", ephemeral: true, autoStopInterval: 30, labels: { app: "kintsugi" } },
    { timeout: 120 },
  )) as unknown as Handle;
  open.set(sb.id, sb);
  return { id: sb.id };
}

export async function attachBox(id: string): Promise<Box> {
  if (!open.has(id)) {
    const sb = (await daytona().v0.get(id)) as unknown as Handle;
    open.set(sb.id, sb);
  }
  return { id };
}

export async function exec(
  box: Box,
  cmd: string,
  opts: { cwd?: string; timeoutSec: number; env?: Record<string, string> },
): Promise<ExecResult> {
  const sb = open.get(box.id);
  if (!sb) throw new Error(`Unknown sandbox ${box.id}`);
  const guard = new Promise<ExecResult>((resolve) =>
    setTimeout(() => resolve({ exitCode: null, output: "", timedOut: true }), (opts.timeoutSec + 15) * 1000),
  );
  const run = sb.process
    .executeCommand(cmd, opts.cwd, opts.env, opts.timeoutSec)
    .then((r) => ({ exitCode: r.exitCode, output: r.result ?? "", timedOut: false }))
    .catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      if (/time(d)?\s*out|timeout/i.test(msg)) return { exitCode: null, output: msg, timedOut: true };
      throw e;
    });
  return Promise.race([run, guard]);
}

export async function closeBox(box: Box): Promise<void> {
  const sb = open.get(box.id);
  open.delete(box.id);
  if (sb) await sb.delete(60, false).catch(() => undefined);
}
