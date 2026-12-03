import type { ApiFromModules, FilterApi } from "convex/server";
import type * as automation from "../automation.js";
import type * as http from "../http.js";
import type * as notifications from "../notifications.js";
import type * as requests from "../requests.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";

declare const fullApi: ApiFromModules<{
  automation: typeof automation;
  http: typeof http;
  notifications: typeof notifications;
  requests: typeof requests;
  tools: typeof tools;
  users: typeof users;
}>;

export type AnyApi = typeof fullApi;
export declare const api: FilterApi<
  typeof fullApi,
  import("convex/server").FunctionReference<any, "public">
>;
export declare const internal: FilterApi<
  typeof fullApi,
  import("convex/server").FunctionReference<any, "internal">
>;
