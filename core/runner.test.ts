import { describe, expect, it } from "vitest";
import { detectRunner, reproPathFor, testCommands } from "./runner";

describe("detectRunner", () => {
  it("prefers what the test script calls", () => {
    expect(detectRunner({ scripts: { test: "vitest run" }, devDependencies: { jest: "1" } })).toBe("vitest");
    expect(detectRunner({ scripts: { test: "jest --ci" } })).toBe("jest");
    expect(detectRunner({ scripts: { test: "mocha test/" } })).toBe("mocha");
    expect(detectRunner({ scripts: { test: "node --test" } })).toBe("node");
  });
  it("falls back to dev dependencies, then node:test", () => {
    expect(detectRunner({ scripts: { test: "npm run lint && npm run unit" }, devDependencies: { vitest: "1" } })).toBe("vitest");
    expect(detectRunner({ scripts: {} })).toBe("node");
    expect(detectRunner(null)).toBe("node");
  });
});

describe("testCommands", () => {
  it("runs one file directly and the suite through the test script", () => {
    const v = testCommands("vitest", "npm");
    expect(v.one("test/kintsugi.repro.test.ts")).toBe("npx vitest run 'test/kintsugi.repro.test.ts'");
    expect(v.all).toBe("npm run test");
    expect(testCommands("jest", "pnpm").one("a.test.js")).toBe("npx jest --ci 'a.test.js'");
    expect(testCommands("mocha", "npm").one("test/a.test.js")).toBe("npx mocha 'test/a.test.js'");
    expect(testCommands("node", "yarn").one("test/a.test.js")).toBe("node --test 'test/a.test.js'");
  });
});

describe("reproPathFor", () => {
  it("sits next to the existing tests, with the runner's extension", () => {
    expect(reproPathFor(["src/a.ts", "test/a.test.ts", "test/b.test.ts"], "vitest", true)).toBe("test/kintsugi.repro.test.ts");
    expect(reproPathFor(["lib/a.js", "test/index.js"], "mocha", false)).toBe("test/kintsugi.repro.test.js");
    expect(reproPathFor(["src/a.ts", "src/a.spec.ts"], "vitest", true)).toBe("src/kintsugi.repro.test.ts");
  });
  it("uses the repo root when there are no tests yet", () => {
    expect(reproPathFor(["index.js"], "node", false)).toBe("kintsugi.repro.test.js");
  });
  it("uses .js for jest unless the repo is TypeScript with ts-jest style config", () => {
    expect(reproPathFor(["lib/a.js", "__tests__/a.test.js"], "jest", false)).toBe("__tests__/kintsugi.repro.test.js");
  });
});
