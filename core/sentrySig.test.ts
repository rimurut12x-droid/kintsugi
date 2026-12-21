import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifySentry } from "./sentrySig";

const body = JSON.stringify({ action: "created", data: { issue: { id: "1" } } });
const sign = (b: string, s: string) => createHmac("sha256", s).update(b, "utf8").digest("hex");

describe("verifySentry", () => {
  it("accepts the HMAC-SHA256 hex of the raw body", async () => {
    expect(await verifySentry(body, sign(body, "sek"), "sek")).toBe(true);
  });
  it("rejects a signature made with another secret", async () => {
    expect(await verifySentry(body, sign(body, "other"), "sek")).toBe(false);
  });
  it("rejects a tampered body", async () => {
    expect(await verifySentry(body + " ", sign(body, "sek"), "sek")).toBe(false);
  });
  it("rejects empty signature or empty secret", async () => {
    expect(await verifySentry(body, "", "sek")).toBe(false);
    expect(await verifySentry(body, sign(body, ""), "")).toBe(false);
  });
});
