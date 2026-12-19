import type { QueueItem } from "../types";
import { cx } from "./ui";
import { tr } from "../lib/i18n";

/** Queue fields added by the backend agent merge (API_CONTRACT.md §14). Optional: absent on our own rows. */
export interface AgentMeta {
  status: "agent_recommended" | "agent_watch" | string;
  agent_score: number | null;
  registry_status: string | null;
  registry_note_uz: string | null;
  processed_at: string | null;
  mode: string | null;
  credit: string;
}
export type AgentQueueItem = QueueItem & { source?: "agent"; agent?: AgentMeta };

export function agentOf(item: QueueItem): { added: boolean; meta: AgentMeta } | null {
  const a = item as AgentQueueItem;
  if (!a.agent) return null;
  return { added: a.source === "agent", meta: a.agent };
}

export const isAgentItem = (item: QueueItem) => agentOf(item) !== null;

/** Small spark/robot glyph for the NeoTech agent. */
export function AgentGlyph({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4.5" y="8" width="15" height="11" rx="3.5" />
      <path d="M12 4.5V8M9.2 13h.01M14.8 13h.01M9.5 16.2h5" />
      <circle cx="12" cy="3.6" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * "Agent" chip for queue rows. Rows added by the agent read "Agent tavsiyasi"; our own rows the agent also checked
 * read "Agent tekshirdi". Inspector only — the backend never sends `agent` to the commission.
 */
export function AgentChip({ item, className }: { item: QueueItem; className?: string }) {
  const a = agentOf(item);
  if (!a || item.score === null) return null;
  const label = a.added ? tr("Agent tavsiyasi") : tr("Agent tekshirdi");
  const parts = [
    a.meta.credit || "Risk AI agent: NeoTech",
    a.meta.status === "agent_recommended" ? tr("tekshiruvga tavsiya etdi") : tr("kuzatuvda qoldirdi"),
    a.meta.registry_note_uz,
    a.meta.mode === "replay" ? tr("qayta o‘ynatish rejimi") : null,
  ].filter(Boolean);
  const hint = parts.join(" · ");
  return (
    <span
      className={cx(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-[3px] text-[11.5px] font-semibold leading-none",
        a.added ? "border-[#7c5cf0]/30 bg-[#efe9ff] text-[#4b2fb8]" : "border-[#d9e2f3] bg-white/90 text-[#4b2fb8]",
        className,
      )}
      title={hint}
    >
      <AgentGlyph size={12} />
      {label}
      <span className="sr-only">: {hint}</span>
    </span>
  );
}
