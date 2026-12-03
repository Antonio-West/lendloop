import { ConvexError } from "convex/values";
import type { UserIdentity } from "convex/server";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { UserRole } from "./rules";

type AuthCtx = QueryCtx | MutationCtx;

/**
 * Resolves the authoritative application role on the server.
 * Supports either an explicit Clerk ID allowlist in `ADMIN_CLERK_IDS`
 * or a Clerk JWT template claim `role: "admin"`. Client arguments are never trusted.
 */
export function resolveRoleFromIdentity(identity: UserIdentity): UserRole {
  const rawAdminIds = process.env.ADMIN_CLERK_IDS ?? "";
  const allowlist = rawAdminIds
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  if (allowlist.includes(identity.subject)) {
    return "admin";
  }

  const record = identity as Record<string, unknown>;
  if (record.role === "admin") {
    return "admin";
  }

  return "user";
}

/**
 * Enforces authentication and loads the synced Convex user document.
 */
export async function requireCurrentUser(ctx: AuthCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError("Authentication required");
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .unique();

  if (!user) {
    throw new ConvexError("User profile is not synced yet");
  }

  return user;
}

/**
 * Enforces admin authorization in Convex backend functions.
 */
export async function requireAdmin(ctx: AuthCtx): Promise<Doc<"users">> {
  const user = await requireCurrentUser(ctx);
  if (user.role !== "admin") {
    throw new ConvexError("Forbidden: admin role required");
  }
  return user;
}
