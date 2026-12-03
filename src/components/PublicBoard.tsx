"use client";

import { SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { Lock, Wrench } from "lucide-react";
import { api } from "@convex/_generated/api";
import { TOOL_CATEGORY_LABELS, type ToolCategory } from "@convex/lib/rules";

export function PublicBoard() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-6 border-b border-white/[0.08] pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="block text-xs font-semibold uppercase tracking-wider text-emerald-400">
            Neighborhood Tool Board
          </span>
          <h1 className="mt-2 font-[family-name:var(--font-serif)] text-4xl font-bold tracking-tight text-white">
            LendLoop
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-base">
            Borrow what you need. Lend what you don&apos;t.
          </p>
        </div>

        <SignInButton mode="modal">
          <button
            type="button"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
          >
            <Lock className="h-4 w-4" strokeWidth={1.75} />
            Sign in to lend or borrow
          </button>
        </SignInButton>
      </header>

      <main className="mt-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Available Tools
            </h2>
            <p className="text-sm text-zinc-400">
              Read-only public view. Owner names, tool descriptions, and borrow
              requests stay hidden until you sign in.
            </p>
          </div>
          {tools !== undefined && (
            <span className="rounded-md border border-white/[0.06] bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-300">
              {tools.length} available
            </span>
          )}
        </div>

        {tools === undefined ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="h-24 rounded-xl border border-white/[0.06] bg-zinc-900/50"
              />
            ))}
          </div>
        ) : tools.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-8 text-center">
            <Wrench
              className="mx-auto h-6 w-6 text-zinc-400"
              strokeWidth={1.5}
            />
            <p className="mt-3 text-sm font-medium text-zinc-200">
              No tools are currently available on the board.
            </p>
            <p className="mt-1 text-sm text-zinc-400">
              Sign in to list the first neighborhood tool.
            </p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => (
              <li
                key={tool._id}
                className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-zinc-900/60 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="text-base font-medium text-white">
                    {tool.name}
                  </span>
                  <span className="shrink-0 rounded-md border border-white/[0.06] bg-zinc-800/80 px-2.5 py-1 text-xs text-zinc-300">
                    {TOOL_CATEGORY_LABELS[tool.category as ToolCategory] ??
                      tool.category}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
