import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { MSG_INFRA } from "../core/verdict";
import { phaseV } from "./schema";

export const MAX_TEXT = 4000;
export const STUCK_MS = 20 * 60 * 1000;

export const log = internalMutation({
  args: { runId: v.id("runs"), phase: phaseV, text: v.string() },
  handler: async (ctx, { runId, phase, text }) => {
    const t = Date.now();
    await ctx.db.insert("events", { runId, phase, t, text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT - 1) + "…" : text });
    await ctx.db.patch("runs", runId, { updatedAt: t });
  },
});

// A run that has made no progress for 20 minutes lost its action (time limit or crash): stop it.
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - STUCK_MS;
    for (const status of ["queued", "baseline", "reproducing", "patching"] as const) {
      const rows = await ctx.db.query("runs").withIndex("by_status", (q) => q.eq("status", status).lt("updatedAt", cutoff)).take(50);
      for (const r of rows) {
        await ctx.db.patch("runs", r._id, { status: "done", verdict: "infra", message: MSG_INFRA, finishedAt: Date.now(), updatedAt: Date.now() });
        await ctx.db.insert("events", { runId: r._id, phase: "verdict", t: Date.now(), text: "Stopped: no progress for 20 minutes." });
        if (r.boxId) await ctx.scheduler.runAfter(0, internal.boxes.close, { boxId: r.boxId });
      }
    }
  },
});
