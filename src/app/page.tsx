"use client";

import { Show } from "@clerk/nextjs";
import { Terminal } from "lucide-react";
import { LendLoopWorkspace } from "@/components/LendLoopWorkspace";
import { useEnvReady } from "@/components/Providers";
import { PublicBoard } from "@/components/PublicBoard";

export default function HomePage() {
  const envReady = useEnvReady();

  if (!envReady) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/70 p-6 sm:p-8">
          <span className="block text-xs font-semibold uppercase tracking-wider text-emerald-400">
            Local Configuration Required
          </span>
          <h1 className="mt-2 font-[family-name:var(--font-serif)] text-3xl font-bold text-white">
            LendLoop
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-300">
            Borrow what you need. Lend what you don&apos;t.
          </p>

          <div className="mt-6 rounded-xl border border-white/[0.06] bg-zinc-950/70 p-4 text-sm text-zinc-300">
            <div className="flex items-center gap-2 font-medium text-white">
              <Terminal className="h-4 w-4 text-emerald-400" strokeWidth={1.75} />
              <span>Connect Clerk and Convex to run the board</span>
            </div>
            <ol className="mt-3 list-inside list-decimal space-y-1.5 text-zinc-400">
              <li>
                Copy <code className="text-zinc-200">.env.example</code> to{" "}
                <code className="text-zinc-200">.env.local</code>.
              </li>
              <li>
                Add{" "}
                <code className="text-zinc-200">
                  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
                </code>{" "}
                and <code className="text-zinc-200">CLERK_SECRET_KEY</code>.
              </li>
              <li>
                Run <code className="text-zinc-200">npx convex dev</code> to
                populate{" "}
                <code className="text-zinc-200">NEXT_PUBLIC_CONVEX_URL</code>.
              </li>
            </ol>
          </div>
        </div>
      </main>
    );
  }

  return (
    <>
      <Show when="signed-out">
        <PublicBoard />
      </Show>
      <Show when="signed-in">
        <LendLoopWorkspace />
      </Show>
    </>
  );
}
