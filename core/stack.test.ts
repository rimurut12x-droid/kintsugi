import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromSentryEvent, normPath, parseStack, reproMatches, topRepoFrame } from "./stack";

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

describe("browser frames from source maps", () => {
  it("normPath strips ../ prefixes and page URLs down to the repo path", () => {
    expect(normPath("../../src/split.ts")).toBe("src/split.ts");
    expect(normPath("https://giddy-x.convex.site/demo/src/dates.ts")).toBe("src/dates.ts");
    expect(normPath("https://giddy-x.convex.site/demo/assets/index-Bg1kF_44.js")).toBe("index-Bg1kF_44.js");
  });
  it("topRepoFrame skips native and anonymous frames", () => {
    const sig = {
      type: "RangeError",
      message: "Invalid time value",
      frames: [
        { file: "[native code]", fn: "Date.toISOString", line: null },
        { file: "<anonymous>", fn: "x", line: null },
        { file: "src/dates.ts", fn: "dueLabel", line: 28 },
      ],
    };
    expect(topRepoFrame(sig)?.fn).toBe("dueLabel");
  });
});

describe("reproMatches with receiver prefixes", () => {
  const sig = { type: "Error", message: "ENOENT", frames: [{ file: "lib/ensure/symlink.js", fn: "createSymlinkSync", line: 49 }] };
  it("matches the same function called through another receiver", () => {
    const out = "Error: ENOENT: x\n    at Object.createSymlinkSync (/home/daytona/repo/lib/ensure/symlink.js:49:24)\n";
    expect(reproMatches(sig, out)).toBe(true);
  });
  it("matches across [as alias] and Function./async prefixes", () => {
    const s2 = { type: "TypeError", message: "x", frames: [{ file: "src/impl/util.js", fn: "Function.bestBy", line: 55 }] };
    expect(reproMatches(s2, "TypeError: x\n    at async bestBy [as pick] (/r/src/impl/util.js:55:3)\n")).toBe(true);
  });
  it("still refuses a different function in the same file", () => {
    const out = "Error: ENOENT: x\n    at Object.removeSync (/home/daytona/repo/lib/ensure/symlink.js:80:2)\n";
    expect(reproMatches(sig, out)).toBe(false);
  });
});
