import { describe, expect, it } from "vitest";
import { detectPM, pmCommands } from "./pm";

describe("detectPM", () => {
  it("detects pnpm", () => expect(detectPM(["package.json", "pnpm-lock.yaml"])).toBe("pnpm"));
  it("detects yarn", () => expect(detectPM(["package.json", "yarn.lock"])).toBe("yarn"));
  it("treats a repo with no lockfile as npm", () => expect(detectPM(["package.json"])).toBe("npm"));
});

describe("pmCommands", () => {
  it("bumps with npm", () => expect(pmCommands("npm").bump("react")).toBe("npm install react@latest"));
  it("bumps with pnpm", () => expect(pmCommands("pnpm").bump("react")).toBe("pnpm add react@latest"));
  it("bumps with yarn", () => expect(pmCommands("yarn").bump("react")).toBe("yarn add react@latest"));
  it("runs a script", () => expect(pmCommands("pnpm").run("test")).toBe("pnpm run test"));
});
