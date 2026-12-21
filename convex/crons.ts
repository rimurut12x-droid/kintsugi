import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("sweep stuck runs", { minutes: 5 }, internal.events.sweep, {});
export default crons;
