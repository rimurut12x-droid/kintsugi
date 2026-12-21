import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromSentryEvent, parseStack, reproMatches, topRepoFrame } from "./stack";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");
const MSG = "Cannot read properties of undefined (reading 'amount')";

describe("parseStack", () => {
  it("reads a V8 stack", () => {
    const sig = parseStack(fx("node-stack.txt"))!;
    expect(sig.type).toBe("TypeError");
    expect(sig.message).toBe(MSG);
    expect(sig.frames[0]).toEqual({ file: "src/split.ts", fn: "shareOf", line: 14 });
    expect(topRepoFrame(sig)).toEqual({ file: "src/split.ts", fn: "shareOf", line: 14 });
  });
  it("returns null without a stack", () => {
    expect(parseStack("no stack here")).toBeNull();
  });
  it("skips node_modules and node: frames for the top repo frame", () => {
    const sig = parseStack("Error: x\n    at a (/app/node_modules/x/i.js:1:1)\n    at node:internal/y:2:2\n    at b (/app/lib/b.js:3:3)")!;
    expect(topRepoFrame(sig)).toEqual({ file: "lib/b.js", fn: "b", line: 3 });
  });
});

describe("fromSentryEvent", () => {
  it("reads the last exception, innermost in-app frame first", () => {
    const sig = fromSentryEvent(JSON.parse(fx("sentry-event.json")))!;
    expect(sig.type).toBe("TypeError");
    expect(sig.message).toBe(MSG);
    expect(sig.frames[0]).toEqual({ file: "src/split.ts", fn: "shareOf", line: 14 });
    expect(sig.frames.map((f) => f.file)).not.toContain("node_modules/react-dom/cjs/react-dom.js");
  });
  it("returns null for an event without an exception", () => {
    expect(fromSentryEvent({ entries: [] })).toBeNull();
    expect(fromSentryEvent(null)).toBeNull();
  });
});

describe("reproMatches", () => {
  const sig = parseStack(fx("node-stack.txt"))!;
  it("matches vitest output with same type and top frame", () => {
    expect(reproMatches(sig, fx("vitest-fail.txt"))).toBe(true);
  });
  it("matches jest output by path suffix", () => {
    const js = { ...sig, frames: [{ file: "lib/split.js", fn: "shareOf", line: 14 }] };
    expect(reproMatches(js, fx("jest-fail.txt"))).toBe(true);
  });
  it("rejects a different error type", () => {
    expect(reproMatches(sig, fx("vitest-fail.txt").replace(/TypeError/g, "RangeError"))).toBe(false);
  });
  it("rejects the same type in another file", () => {
    expect(reproMatches(sig, fx("vitest-fail.txt").replace(/src\/split\.ts/g, "src/other.ts"))).toBe(false);
  });
  it("rejects when the want signature has no repo frame", () => {
    expect(reproMatches({ type: "TypeError", message: MSG, frames: [] }, fx("vitest-fail.txt"))).toBe(false);
  });
});
