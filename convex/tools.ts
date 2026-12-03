import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { categoryValidator, conditionValidator } from "./schema";
import { requireCurrentUser } from "./lib/auth";
import { canDeleteTool, canEditTool } from "./lib/rules";

function sanitizeText(value: string, field: string, min: number, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new ConvexError(
      `${field} must be between ${min} and ${max} characters.`
    );
  }
  return trimmed;
}

/**
 * Public read-only listing of available tools.
 * Enforces strict data minimisation: returns ONLY id, name, and category
 * with zero owner details, descriptions, or contact data.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_available", (q) => q.eq("isAvailable", true))
      .order("desc")
      .collect();

    return tools.map((tool) => ({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
    }));
  },
});

/**
 * Authenticated directory of all tools, optionally filtered by category.
 */
export const listAuthenticated = query({
  args: {
    category: v.optional(categoryValidator),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireCurrentUser(ctx);

    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .order("desc")
          .collect()
      : await ctx.db.query("tools").order("desc").collect();

    const ownerIds = Array.from(new Set(tools.map((t) => t.ownerId)));
    const owners = await Promise.all(ownerIds.map((id) => ctx.db.get(id)));
    const ownerMap = new Map(
      owners.filter(Boolean).map((u) => [u!._id, u!])
    );

    return tools.map((tool) => {
      const owner = ownerMap.get(tool.ownerId);
      return {
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        isAvailable: tool.isAvailable,
        isMine: tool.ownerId === currentUser._id,
        ownerDisplayName: owner?.displayName ?? "Neighbor",
        ownerTrustedLender: owner?.trustedLender ?? false,
        createdAt: tool.createdAt,
      };
    });
  },
});

/**
 * Authenticated list of tools owned by the current user.
 */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const currentUser = await requireCurrentUser(ctx);

    return await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", currentUser._id))
      .order("desc")
      .collect();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireCurrentUser(ctx);
    const name = sanitizeText(args.name, "Tool name", 2, 80);
    const description = sanitizeText(args.description, "Description", 4, 500);
    const now = Date.now();

    return await ctx.db.insert("tools", {
      ownerId: currentUser._id,
      name,
      category: args.category,
      condition: args.condition,
      description,
      isAvailable: true,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireCurrentUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError("Tool not found");
    }
    if (!canEditTool(currentUser, tool)) {
      throw new ConvexError("Forbidden: you can only edit your own listings");
    }

    const name = sanitizeText(args.name, "Tool name", 2, 80);
    const description = sanitizeText(args.description, "Description", 4, 500);

    await ctx.db.patch(tool._id, {
      name,
      category: args.category,
      condition: args.condition,
      description,
      updatedAt: Date.now(),
    });

    return tool._id;
  },
});

/**
 * Deletes a listing. Owners can delete their own listing; admins can remove any listing.
 */
export const remove = mutation({
  args: {
    toolId: v.id("tools"),
  },
  handler: async (ctx, args) => {
    const currentUser = await requireCurrentUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) {
      throw new ConvexError("Tool not found");
    }
    if (!canDeleteTool(currentUser, tool)) {
      throw new ConvexError("Forbidden: you cannot remove this listing");
    }

    const relatedLoans = await ctx.db
      .query("borrowRequests")
      .withIndex("by_tool", (q) => q.eq("toolId", tool._id))
      .collect();

    const activeLoan = relatedLoans.find((loan) => loan.status === "approved");
    if (activeLoan && currentUser.role !== "admin") {
      throw new ConvexError(
        "Mark the active loan as returned before deleting this tool."
      );
    }

    for (const loan of relatedLoans) {
      if (loan.status === "pending") {
        await ctx.db.patch(loan._id, {
          status: "declined",
          updatedAt: Date.now(),
        });
      }
    }

    await ctx.db.delete(tool._id);
    return { deletedId: tool._id };
  },
});
