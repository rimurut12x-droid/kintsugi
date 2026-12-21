/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agent from "../agent.js";
import type * as backtest from "../backtest.js";
import type * as boxes from "../boxes.js";
import type * as crons from "../crons.js";
import type * as events from "../events.js";
import type * as github from "../github.js";
import type * as http from "../http.js";
import type * as intake from "../intake.js";
import type * as pipeline from "../pipeline.js";
import type * as runs from "../runs.js";
import type * as sandbox from "../sandbox.js";
import type * as telemetry from "../telemetry.js";
import type * as tools from "../tools.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agent: typeof agent;
  backtest: typeof backtest;
  boxes: typeof boxes;
  crons: typeof crons;
  events: typeof events;
  github: typeof github;
  http: typeof http;
  intake: typeof intake;
  pipeline: typeof pipeline;
  runs: typeof runs;
  sandbox: typeof sandbox;
  telemetry: typeof telemetry;
  tools: typeof tools;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  staticHosting: import("@convex-dev/static-hosting/_generated/component.js").ComponentApi<"staticHosting">;
};
