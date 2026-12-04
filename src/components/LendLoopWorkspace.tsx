"use client";

import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  Check,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  TOOL_CATEGORIES,
  TOOL_CATEGORY_LABELS,
  TOOL_CONDITIONS,
  TOOL_CONDITION_LABELS,
  getTodayIsoDate,
  type ToolCategory,
  type ToolCondition,
} from "@convex/lib/rules";
import { ModalDialog } from "./ModalDialog";

type ActiveTab = "browse" | "listings" | "requests" | "incoming" | "admin";

interface ToolDraft {
  toolId?: Id<"tools">;
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

const EMPTY_TOOL: ToolDraft = {
  name: "",
  category: "power-tools",
  condition: "good",
  description: "",
};

function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays} day${diffDays === 1 ? "" : "s"} ago`;
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    approved: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    declined: "border-zinc-700 bg-zinc-800/80 text-zinc-400",
    returned: "border-blue-500/30 bg-blue-500/10 text-blue-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${styles[status] ?? "border-white/10 bg-zinc-800 text-zinc-300"}`}
    >
      {status}
    </span>
  );
}

function AutomationLogStrip({
  events,
}: {
  events: Array<{
    _id: string;
    eventType: string;
    summary: string;
    status: string;
    createdAt: number;
  }>;
}) {
  if (!events.length) return null;

  return (
    <div className="mt-3 rounded-xl border border-white/[0.06] bg-zinc-950/60 p-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
        Recent automation activity
      </p>
      <ul className="mt-1.5 space-y-1">
        {events.map((ev) => (
          <li
            key={ev._id}
            className="flex items-center justify-between gap-3 text-xs text-zinc-300"
          >
            <span className="flex items-center gap-1.5">
              <Clock
                className="h-3.5 w-3.5 shrink-0 text-zinc-400"
                strokeWidth={1.75}
              />
              <span>{ev.summary}</span>
            </span>
            <span className="shrink-0 text-zinc-400">
              {formatRelativeTime(ev.createdAt)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LendLoopWorkspace() {
  const { isAuthenticated } = useConvexAuth();
  const syncUser = useMutation(api.users.syncCurrentUser);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");

  const [tab, setTab] = useState<ActiveTab>("browse");
  const [categoryFilter, setCategoryFilter] = useState<ToolCategory | "all">(
    "all"
  );
  const [statusNotice, setStatusNotice] = useState<string>("");
  const [actionError, setActionError] = useState<string>("");

  const [toolModalOpen, setToolModalOpen] = useState(false);
  const [toolDraft, setToolDraft] = useState<ToolDraft>(EMPTY_TOOL);
  const [toolSaving, setToolSaving] = useState(false);
  const [toolFormError, setToolFormError] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<{
    id: Id<"tools">;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [borrowTarget, setBorrowTarget] = useState<{
    id: Id<"tools">;
    name: string;
    ownerDisplayName: string;
  } | null>(null);
  const [startDate, setStartDate] = useState(() => getTodayIsoDate());
  const [endDate, setEndDate] = useState(() => getTodayIsoDate());
  const [borrowNote, setBorrowNote] = useState("");
  const [borrowSaving, setBorrowSaving] = useState(false);
  const [borrowFormError, setBorrowFormError] = useState("");

  useEffect(() => {
    if (!isAuthenticated) return;
    void syncUser({});
  }, [isAuthenticated, syncUser]);

  const isSynced = Boolean(me);
  const isAdmin = me?.role === "admin";

  const allTools = useQuery(
    api.tools.listAuthenticated,
    isSynced
      ? categoryFilter === "all"
        ? {}
        : { category: categoryFilter }
      : "skip"
  );
  const myListings = useQuery(api.tools.listMine, isSynced ? {} : "skip");
  const myRequests = useQuery(
    api.requests.listMyRequests,
    isSynced ? {} : "skip"
  );
  const incomingRequests = useQuery(
    api.requests.listIncoming,
    isSynced ? {} : "skip"
  );
  const adminLoans = useQuery(
    api.requests.listAllAdmin,
    isAdmin ? {} : "skip"
  );
  const adminLenders = useQuery(
    api.users.listLendersAdmin,
    isAdmin ? {} : "skip"
  );

  const createTool = useMutation(api.tools.create);
  const updateTool = useMutation(api.tools.update);
  const removeTool = useMutation(api.tools.remove);
  const createRequest = useMutation(api.requests.create);
  const decideRequest = useMutation(api.requests.decide);
  const markReturned = useMutation(api.requests.markReturned);
  const setTrustedLender = useMutation(api.users.setTrustedLender);

  const filterSelectId = useId();
  const toolNameId = useId();
  const toolNameErrId = useId();
  const toolCategoryId = useId();
  const toolConditionId = useId();
  const toolDescId = useId();
  const toolDescErrId = useId();
  const borrowStartId = useId();
  const borrowStartErrId = useId();
  const borrowEndId = useId();
  const borrowEndErrId = useId();
  const borrowNoteId = useId();

  function announce(msg: string) {
    setActionError("");
    setStatusNotice(msg);
  }

  function openNewToolModal() {
    setToolDraft(EMPTY_TOOL);
    setToolFormError("");
    setToolModalOpen(true);
  }

  function openEditToolModal(tool: {
    _id: Id<"tools">;
    name: string;
    category: ToolCategory;
    condition: ToolCondition;
    description: string;
  }) {
    setToolDraft({
      toolId: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      description: tool.description,
    });
    setToolFormError("");
    setToolModalOpen(true);
  }

  async function handleSaveTool(e: FormEvent) {
    e.preventDefault();
    setToolFormError("");
    setToolSaving(true);
    try {
      if (toolDraft.toolId) {
        await updateTool({
          toolId: toolDraft.toolId,
          name: toolDraft.name,
          category: toolDraft.category,
          condition: toolDraft.condition,
          description: toolDraft.description,
        });
        announce(`Updated "${toolDraft.name.trim()}".`);
      } else {
        await createTool({
          name: toolDraft.name,
          category: toolDraft.category,
          condition: toolDraft.condition,
          description: toolDraft.description,
        });
        announce(`Listed "${toolDraft.name.trim()}".`);
      }
      setToolModalOpen(false);
    } catch (err) {
      setToolFormError(
        err instanceof Error ? err.message : "Could not save tool listing."
      );
    } finally {
      setToolSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError("");
    try {
      await removeTool({ toolId: deleteTarget.id });
      announce(`Removed "${deleteTarget.name}".`);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to remove tool listing."
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleSubmitBorrow(e: FormEvent) {
    e.preventDefault();
    if (!borrowTarget) return;
    setBorrowFormError("");
    setBorrowSaving(true);
    try {
      await createRequest({
        toolId: borrowTarget.id,
        startDate,
        endDate,
        note: borrowNote || undefined,
      });
      announce(`Requested "${borrowTarget.name}".`);
      setBorrowTarget(null);
      setBorrowNote("");
    } catch (err) {
      setBorrowFormError(
        err instanceof Error ? err.message : "Could not submit borrow request."
      );
    } finally {
      setBorrowSaving(false);
    }
  }

  async function handleDecision(
    loanId: Id<"borrowRequests">,
    decision: "approved" | "declined"
  ) {
    setActionError("");
    try {
      await decideRequest({ loanId, decision });
      announce(`Request ${decision}.`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not update request."
      );
    }
  }

  async function handleMarkReturned(loanId: Id<"borrowRequests">) {
    setActionError("");
    try {
      await markReturned({ loanId });
      announce("Loan marked as returned.");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not mark loan returned."
      );
    }
  }

  async function handleToggleTrusted(
    userId: Id<"users">,
    nextTrusted: boolean
  ) {
    setActionError("");
    try {
      await setTrustedLender({ userId, trustedLender: nextTrusted });
      announce(
        nextTrusted ? "Marked as Trusted Lender." : "Removed Trusted Lender badge."
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not update lender status."
      );
    }
  }

  const tabs: Array<{ id: ActiveTab; label: string; count?: number }> = [
    { id: "browse", label: "Browse Tools", count: allTools?.length },
    { id: "listings", label: "My Listings", count: myListings?.length },
    { id: "requests", label: "My Requests", count: myRequests?.length },
    {
      id: "incoming",
      label: "Incoming Requests",
      count: incomingRequests?.filter((r) => r.status === "pending").length,
    },
    ...(isAdmin ? [{ id: "admin" as const, label: "Admin" }] : []),
  ];

  const todayIso = getTodayIsoDate();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="visually-hidden" aria-live="polite" role="status">
        {statusNotice}
      </div>

      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-[family-name:var(--font-serif)] text-3xl font-bold tracking-tight text-white">
              LendLoop
            </h1>
            {me && (
              <span className="rounded-md border border-white/[0.08] bg-zinc-900 px-2.5 py-0.5 text-xs font-medium uppercase tracking-wider text-zinc-300">
                {me.role}
              </span>
            )}
            {me?.trustedLender && (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                Trusted Lender
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-zinc-400">
            Borrow what you need. Lend what you don&apos;t.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={openNewToolModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
            List a tool
          </button>
          <UserButton />
        </div>
      </header>

      {actionError && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
        >
          {actionError}
        </div>
      )}

      <nav
        aria-label="Workspace views"
        className="mt-6 flex flex-wrap gap-2 border-b border-white/[0.08] pb-3"
      >
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              }`}
            >
              <span>{item.label}</span>
              {typeof item.count === "number" && (
                <span className="rounded bg-zinc-950/80 px-1.5 py-0.5 text-xs text-zinc-400">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <main className="mt-6">
        {!isSynced ? (
          <p className="text-sm text-zinc-400">Syncing neighbor profile...</p>
        ) : null}

        {isSynced && tab === "browse" && (
          <section aria-label="Browse neighbor tools">
            <search className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <form
                onSubmit={(e) => e.preventDefault()}
                className="flex flex-col gap-1.5"
              >
                <label
                  htmlFor={filterSelectId}
                  className="text-xs font-semibold uppercase tracking-wider text-zinc-400"
                >
                  Filter by category
                </label>
                <select
                  id={filterSelectId}
                  name="category"
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(e.target.value as ToolCategory | "all")
                  }
                  className="ll-control rounded-xl border border-white/[0.1] bg-zinc-900 px-3 text-sm text-white"
                >
                  <option value="all">All categories</option>
                  {TOOL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {TOOL_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </form>
            </search>

            {allTools === undefined ? (
              <p className="text-sm text-zinc-400">Loading tools...</p>
            ) : allTools.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-8 text-center text-sm text-zinc-400">
                No tools found in this category.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {allTools.map((tool) => (
                  <article
                    key={tool._id}
                    className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <h2 className="text-base font-semibold text-white">
                          {tool.name}
                        </h2>
                        <span
                          className={`shrink-0 rounded-md border px-2 py-0.5 text-xs font-medium ${
                            tool.isAvailable
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                              : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                          }`}
                        >
                          {tool.isAvailable ? "Available" : "On Loan"}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-2">
                        <span className="rounded-md border border-white/[0.06] bg-zinc-800/80 px-2 py-0.5 text-xs text-zinc-300">
                          {TOOL_CATEGORY_LABELS[tool.category as ToolCategory]}
                        </span>
                        <span className="rounded-md border border-white/[0.06] bg-zinc-800/80 px-2 py-0.5 text-xs text-zinc-300">
                          {TOOL_CONDITION_LABELS[tool.condition as ToolCondition]}
                        </span>
                      </div>

                      <p className="mt-3 text-sm leading-relaxed text-zinc-300">
                        {tool.description}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
                      <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                        <span>{tool.ownerDisplayName}</span>
                        {tool.ownerTrustedLender && (
                          <span
                            title="Trusted Lender"
                            className="inline-flex items-center gap-1 text-emerald-400"
                          >
                            <ShieldCheck
                              className="h-3.5 w-3.5"
                              strokeWidth={1.75}
                            />
                            Trusted
                          </span>
                        )}
                      </div>

                      {tool.isMine ? (
                        <span className="text-xs font-medium text-zinc-400">
                          Your listing
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setStartDate(todayIso);
                            setEndDate(todayIso);
                            setBorrowNote("");
                            setBorrowFormError("");
                            setBorrowTarget({
                              id: tool._id,
                              name: tool.name,
                              ownerDisplayName: tool.ownerDisplayName,
                            });
                          }}
                          className="rounded-lg border border-white/[0.12] bg-zinc-800 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:border-white/25 hover:bg-zinc-700"
                        >
                          Request to borrow
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {isSynced && tab === "listings" && (
          <section aria-label="My listings" className="space-y-3">
            {myListings === undefined ? (
              <p className="text-sm text-zinc-400">Loading your listings...</p>
            ) : myListings.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-8 text-center text-sm text-zinc-400">
                You haven&apos;t listed any tools yet.
              </div>
            ) : (
              myListings.map((tool) => (
                <div
                  key={tool._id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-5 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base font-semibold text-white">
                        {tool.name}
                      </h2>
                      <span className="rounded-md border border-white/[0.06] bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">
                        {TOOL_CATEGORY_LABELS[tool.category as ToolCategory]}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-xs font-medium ${
                          tool.isAvailable
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                            : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                        }`}
                      >
                        {tool.isAvailable ? "Available" : "On Loan"}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm text-zinc-300">
                      {tool.description}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditToolModal(tool)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-700"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({ id: tool._id, name: tool.name })
                      }
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Delete
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {isSynced && tab === "requests" && (
          <section aria-label="My borrow requests" className="space-y-3">
            {myRequests === undefined ? (
              <p className="text-sm text-zinc-400">Loading your requests...</p>
            ) : myRequests.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-8 text-center text-sm text-zinc-400">
                You haven&apos;t requested any tools yet.
              </div>
            ) : (
              myRequests.map((loan) => (
                <article
                  key={loan._id}
                  className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-base font-semibold text-white">
                          {loan.toolName}
                        </h2>
                        <StatusBadge status={loan.status} />
                      </div>
                      <p className="mt-1 text-sm text-zinc-300">
                        Lender: {loan.ownerDisplayName} · {loan.startDate} to{" "}
                        {loan.endDate}
                      </p>
                      {loan.note && (
                        <p className="mt-1 text-sm text-zinc-400">
                          Note: {loan.note}
                        </p>
                      )}
                    </div>
                  </div>
                  <AutomationLogStrip events={loan.recentAutomation} />
                </article>
              ))
            )}
          </section>
        )}

        {isSynced && tab === "incoming" && (
          <section aria-label="Incoming borrow requests" className="space-y-3">
            {incomingRequests === undefined ? (
              <p className="text-sm text-zinc-400">
                Loading incoming requests...
              </p>
            ) : incomingRequests.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-8 text-center text-sm text-zinc-400">
                No incoming requests yet.
              </div>
            ) : (
              incomingRequests.map((loan) => (
                <article
                  key={loan._id}
                  className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-5"
                >
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-base font-semibold text-white">
                          {loan.toolName}
                        </h2>
                        <StatusBadge status={loan.status} />
                      </div>
                      <p className="mt-1 text-sm text-zinc-300">
                        Borrower: {loan.borrowerDisplayName} · {loan.startDate}{" "}
                        to {loan.endDate}
                      </p>
                      {loan.note && (
                        <p className="mt-1 text-sm text-zinc-400">
                          Note: {loan.note}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {loan.status === "pending" && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDecision(loan._id, "approved")}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
                          >
                            <Check className="h-3.5 w-3.5" strokeWidth={2} />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(loan._id, "declined")}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-700"
                          >
                            <X className="h-3.5 w-3.5" strokeWidth={2} />
                            Decline
                          </button>
                        </>
                      )}
                      {loan.status === "approved" && (
                        <button
                          type="button"
                          onClick={() => handleMarkReturned(loan._id)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-blue-400/30 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-blue-300 transition-colors hover:bg-blue-500/25"
                        >
                          <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                          Mark returned
                        </button>
                      )}
                    </div>
                  </div>
                  <AutomationLogStrip events={loan.recentAutomation} />
                </article>
              ))
            )}
          </section>
        )}

        {isAdmin && tab === "admin" && (
          <section aria-label="Admin moderation" className="space-y-8">
            <div>
              <h2 className="text-base font-semibold text-white">
                Lender Moderation (Trusted Lender Status)
              </h2>
              <div className="mt-3 space-y-2">
                {(adminLenders ?? []).map((lender) => (
                  <div
                    key={lender._id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-zinc-900/60 px-4 py-3"
                  >
                    <div className="flex items-center gap-2.5 text-sm">
                      <span className="font-medium text-white">
                        {lender.displayName}
                      </span>
                      <span className="text-xs text-zinc-400">
                        {lender.listingCount} tool
                        {lender.listingCount === 1 ? "" : "s"}
                      </span>
                      {lender.trustedLender && (
                        <ShieldCheck
                          className="h-4 w-4 text-emerald-400"
                          strokeWidth={1.75}
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleTrusted(lender._id, !lender.trustedLender)
                      }
                      className="rounded-lg border border-white/[0.1] bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-700"
                    >
                      {lender.trustedLender
                        ? "Revoke Trusted Lender"
                        : "Mark Trusted Lender"}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h2 className="text-base font-semibold text-white">
                All Listings (Moderation)
              </h2>
              <div className="mt-3 space-y-2">
                {(allTools ?? []).map((tool) => (
                  <div
                    key={tool._id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-zinc-900/60 px-4 py-3"
                  >
                    <div className="text-sm">
                      <span className="font-medium text-white">
                        {tool.name}
                      </span>{" "}
                      <span className="text-zinc-400">
                        by {tool.ownerDisplayName}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({ id: tool._id, name: tool.name })
                      }
                      className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20"
                    >
                      Remove listing
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h2 className="text-base font-semibold text-white">
                All Platform Loans
              </h2>
              <div className="mt-3 space-y-3">
                {(adminLoans ?? []).length === 0 ? (
                  <p className="text-sm text-zinc-400">No loans recorded yet.</p>
                ) : (
                  (adminLoans ?? []).map((loan) => (
                    <article
                      key={loan._id}
                      className="rounded-xl border border-white/[0.08] bg-zinc-900/60 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-medium text-white">
                          {loan.toolName} ·{" "}
                          <span className="font-normal text-zinc-300">
                            {loan.borrowerDisplayName} from{" "}
                            {loan.ownerDisplayName}
                          </span>
                        </div>
                        <StatusBadge status={loan.status} />
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">
                        Window: {loan.startDate} to {loan.endDate} · Reminders
                        sent: {loan.reminderCount}
                      </p>
                      <AutomationLogStrip events={loan.recentAutomation} />
                    </article>
                  ))
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Create / Edit Tool Modal */}
      <ModalDialog
        open={toolModalOpen}
        onClose={() => setToolModalOpen(false)}
        title={toolDraft.toolId ? "Edit Tool Listing" : "List a Tool"}
        lightDismiss={false}
      >
        <form onSubmit={handleSaveTool} className="space-y-4">
          {toolFormError && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200"
            >
              {toolFormError}
            </div>
          )}

          <div className="flex flex-col">
            <label
              htmlFor={toolNameId}
              className="mb-1.5 text-sm font-medium text-zinc-200"
            >
              Tool name <span aria-hidden="true">*</span>
            </label>
            <input
              id={toolNameId}
              name="name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              autoFocus
              value={toolDraft.name}
              onChange={(e) =>
                setToolDraft((d) => ({ ...d, name: e.target.value }))
              }
              aria-describedby={toolNameErrId}
              placeholder="e.g. DeWalt 20V Cordless Drill"
              className="ll-control rounded-xl border border-white/[0.1] bg-zinc-950 px-3 text-white"
            />
            <span id={toolNameErrId} className="ll-error-msg">
              Enter a tool name between 2 and 80 characters.
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col">
              <label
                htmlFor={toolCategoryId}
                className="mb-1.5 text-sm font-medium text-zinc-200"
              >
                Category <span aria-hidden="true">*</span>
              </label>
              <select
                id={toolCategoryId}
                name="category"
                required
                value={toolDraft.category}
                onChange={(e) =>
                  setToolDraft((d) => ({
                    ...d,
                    category: e.target.value as ToolCategory,
                  }))
                }
                className="ll-control rounded-xl border border-white/[0.1] bg-zinc-950 px-3 text-white"
              >
                {TOOL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {TOOL_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col">
              <label
                htmlFor={toolConditionId}
                className="mb-1.5 text-sm font-medium text-zinc-200"
              >
                Condition <span aria-hidden="true">*</span>
              </label>
              <select
                id={toolConditionId}
                name="condition"
                required
                value={toolDraft.condition}
                onChange={(e) =>
                  setToolDraft((d) => ({
                    ...d,
                    condition: e.target.value as ToolCondition,
                  }))
                }
                className="ll-control rounded-xl border border-white/[0.1] bg-zinc-950 px-3 text-white"
              >
                {TOOL_CONDITIONS.map((cond) => (
                  <option key={cond} value={cond}>
                    {TOOL_CONDITION_LABELS[cond]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col">
            <label
              htmlFor={toolDescId}
              className="mb-1.5 text-sm font-medium text-zinc-200"
            >
              Short description <span aria-hidden="true">*</span>
            </label>
            <textarea
              id={toolDescId}
              name="description"
              required
              minLength={4}
              maxLength={500}
              rows={3}
              value={toolDraft.description}
              onChange={(e) =>
                setToolDraft((d) => ({ ...d, description: e.target.value }))
              }
              aria-describedby={toolDescErrId}
              placeholder="Included accessories, pickup notes, or usage guidance."
              className="ll-control rounded-xl border border-white/[0.1] bg-zinc-950 p-3 text-white"
            />
            <span id={toolDescErrId} className="ll-error-msg">
              Provide a short description between 4 and 500 characters.
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setToolModalOpen(false)}
              className="min-h-[44px] rounded-xl border border-white/[0.1] bg-zinc-800 px-4 text-sm font-medium text-zinc-200 hover:bg-zinc-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={toolSaving}
              className="min-h-[44px] rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {toolSaving
                ? "Saving..."
                : toolDraft.toolId
                  ? "Save changes"
                  : "Publish tool"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Borrow Request Modal */}
      <ModalDialog
        open={Boolean(borrowTarget)}
        onClose={() => setBorrowTarget(null)}
        title={
          borrowTarget ? `Request ${borrowTarget.name}` : "Request to Borrow"
        }
        lightDismiss={false}
      >
        <form onSubmit={handleSubmitBorrow} className="space-y-4">
          {borrowFormError && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200"
            >
              {borrowFormError}
            </div>
          )}

          <p className="text-sm text-zinc-400">
            Lender: {borrowTarget?.ownerDisplayName}
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col">
              <label
                htmlFor={borrowStartId}
                className="mb-1.5 text-sm font-medium text-zinc-200"
              >
                Start date <span aria-hidden="true">*</span>
              </label>
              <input
                id={borrowStartId}
                name="startDate"
                type="date"
                required
                min={todayIso}
                autoFocus
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                aria-describedby={borrowStartErrId}
                className="ll-control rounded-xl border border-white/[0.1] bg-zinc-950 px-3 text-white"
              />
              <span id={borrowStartErrId} className="ll-error-msg">
                Choose a start date today or later.
              </span>
            </div>

            <div className="flex flex-col">
              <label
                htmlFor={borrowEndId}
                className="mb-1.5 text-sm font-medium text-zinc-200"
              >
                Return date <span aria-hidden="true">*</span>
              </label>
              <input
                id={borrowEndId}
                name="endDate"
                type="date"
                required
                min={startDate || todayIso}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                aria-describedby={borrowEndErrId}
                className="ll-control rounded-xl border border-white/[0.1] bg-zinc-950 px-3 text-white"
              />
              <span id={borrowEndErrId} className="ll-error-msg">
                Return date must be on or after the start date.
              </span>
            </div>
          </div>

          <div className="flex flex-col">
            <label
              htmlFor={borrowNoteId}
              className="mb-1.5 text-sm font-medium text-zinc-200"
            >
              Note for lender (optional)
            </label>
            <textarea
              id={borrowNoteId}
              name="note"
              rows={2}
              maxLength={300}
              value={borrowNote}
              onChange={(e) => setBorrowNote(e.target.value)}
              placeholder="Weekend project, happy to pick up Saturday morning."
              className="ll-control rounded-xl border border-white/[0.1] bg-zinc-950 p-3 text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBorrowTarget(null)}
              className="min-h-[44px] rounded-xl border border-white/[0.1] bg-zinc-800 px-4 text-sm font-medium text-zinc-200 hover:bg-zinc-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={borrowSaving}
              className="min-h-[44px] rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {borrowSaving ? "Sending..." : "Send request"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Confirmation Modal (autofocus on Cancel per dialog guide) */}
      <ModalDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Remove listing?"
      >
        <p className="text-sm text-zinc-300">
          Remove <strong>{deleteTarget?.name}</strong> from LendLoop? Pending
          borrow requests will be declined.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setDeleteTarget(null)}
            className="min-h-[44px] rounded-xl border border-white/[0.1] bg-zinc-800 px-4 text-sm font-medium text-zinc-200 hover:bg-zinc-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleConfirmDelete}
            className="min-h-[44px] rounded-xl bg-red-500 px-4 text-sm font-semibold text-white hover:bg-red-400 disabled:opacity-60"
          >
            {deleting ? "Removing..." : "Remove"}
          </button>
        </div>
      </ModalDialog>
    </div>
  );
}
