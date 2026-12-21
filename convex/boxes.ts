"use node";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { attachBox, closeBox } from "./sandbox";

export const close = internalAction({
  args: { boxId: v.string() },
  handler: async (_ctx, { boxId }) => {
    const box = await attachBox(boxId).catch(() => null);
    if (box) await closeBox(box);
  },
});
