import { describe, expect, it } from "vitest";
import { pickNode } from "./node";

describe("pickNode", () => {
  it("reads .nvmrc", () => expect(pickNode("v18.17.0\n", null)).toBe("18"));
  it("uses 22 for an open-ended engines range", () => expect(pickNode(null, ">=20")).toBe("22"));
  it("uses an open-ended lower bound above 22", () => expect(pickNode(null, ">=24")).toBe("24"));
  it("keeps a closed range's highest major", () => expect(pickNode(null, "^18 || ^20")).toBe("20"));
  it("defaults to 22", () => expect(pickNode(null, null)).toBe("22"));
  it("maps lts aliases to 22", () => expect(pickNode("lts/*", null)).toBe("22"));
  it("treats any open-ended alternative as open", () => expect(pickNode(null, "^16.14.0 || >=18")).toBe("22"));
  it("never goes below 18", () => expect(pickNode(null, "^10")).toBe("18"));
});
