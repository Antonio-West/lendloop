import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  requireAdmin,
  resolveRoleFromIdentity,
} from "./lib/auth";

/**
 * Upserts the signed-in Clerk identity into the Convex `users` table.
 * Role assignment is derived strictly on the server from JWT claims / `ADMIN_CLERK_IDS`.
 */
export const syncCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return null;
    }

    const role = resolveRoleFromIdentity(identity);
    const displayName =
      identity.name?.trim() ||
      identity.givenName?.trim() ||
      identity.nickname?.trim() ||
      "Neighbor";
    const contactEmail = identity.email?.trim() || undefined;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        displayName,
        contactEmail,
        role,
      });
      return existing._id;
    }

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      displayName,
      contactEmail,
      role,
      trustedLender: false,
      createdAt: Date.now(),
    });
  },
});

/**
 * Returns the minimal profile for the active user, or null when signed out.
 */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return null;
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) {
      return null;
    }

    return {
      _id: user._id,
      displayName: user.displayName,
      role: user.role,
      trustedLender: user.trustedLender,
    };
  },
});

/**
 * Admin-only listing of lenders to manage "Trusted Lender" status.
 * Excludes raw email addresses and Clerk identifiers from UI payloads.
 */
export const listLendersAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const [users, tools] = await Promise.all([
      ctx.db.query("users").collect(),
      ctx.db.query("tools").collect(),
    ]);

    const listingCountByOwner = new Map<string, number>();
    for (const tool of tools) {
      listingCountByOwner.set(
        tool.ownerId,
        (listingCountByOwner.get(tool.ownerId) ?? 0) + 1
      );
    }

    return users
      .map((u) => ({
        _id: u._id,
        displayName: u.displayName,
        role: u.role,
        trustedLender: u.trustedLender,
        listingCount: listingCountByOwner.get(u._id) ?? 0,
      }))
      .sort((a, b) => b.listingCount - a.listingCount);
  },
});

/**
 * Admin-only mutation to mark or unmark a user as a "Trusted Lender".
 */
export const setTrustedLender = mutation({
  args: {
    userId: v.id("users"),
    trustedLender: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw new Error("Target user not found");
    }

    await ctx.db.patch(args.userId, {
      trustedLender: args.trustedLender,
    });

    return { userId: args.userId, trustedLender: args.trustedLender };
  },
});
