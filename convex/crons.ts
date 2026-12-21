import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("sweep stuck runs", { minutes: 5 }, internal.events.sweep, {});
// No-op unless Sentry webhooks are unavailable (SENTRY_CLIENT_SECRET unset, SENTRY_AUTH_TOKEN set).
crons.interval("poll sentry issues", { minutes: 2 }, internal.intake.poll, {});
export default crons;
