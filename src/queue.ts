import type { Command, HandSignal, Identity, Priority, QueueState } from "./types";

export const priorities = {
  normal: { label: "Обычная", note: "Когда будет возможность", color: "#b99af4", rank: 0 },
  important: { label: "Важная", note: "Нужно внимание мастера", color: "#efb958", rank: 1 },
  urgent: { label: "Срочная", note: "Нужно прерваться", color: "#ff7b88", rank: 2 },
} satisfies Record<Priority, { label: string; note: string; color: string; rank: number }>;

export const emptyQueue = (): QueueState => ({ signals: [], processed: [] });
const string = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 160;
export const isPriority = (value: unknown): value is Priority => typeof value === "string" && Object.hasOwn(priorities, value);
export const safeColor = (value: string) => /^#[0-9a-f]{3,8}$/i.test(value) ? value : "#b99af4";

export function readQueue(value: unknown): QueueState {
  if (!value || typeof value !== "object") return emptyQueue();
  const state = value as QueueState;
  return {
    signals: Array.isArray(state.signals) ? state.signals.filter(row => row && string(row.id) && string(row.playerId) &&
      typeof row.playerName === "string" && typeof row.color === "string" && isPriority(row.priority) && Number.isSafeInteger(row.createdAt) && row.createdAt >= 0 && row.createdAt <= 8640000000000000) : [],
    processed: Array.isArray(state.processed) ? state.processed.filter(string).slice(-128) : [],
  };
}

export function readCommand(value: unknown): Command | undefined {
  if (!value || typeof value !== "object") return;
  const c = value as Command;
  if (!string(c.id) || !string(c.playerId)) return;
  if (c.type === "raise" && isPriority(c.priority)) return c;
  if (c.type === "cancel") return c;
  if (c.type === "resolve" && string(c.signalId)) return c;
}

// The current GM assigns the actual position when processing a request.
export function applyCommand(state: QueueState, command: Command, sender: Identity, now = Date.now()): QueueState {
  if (sender.id !== command.playerId || state.processed.includes(command.id) || (command.type === "resolve" && sender.role !== "GM")) return state;
  let signals = state.signals;
  if (command.type === "raise") {
    const previous = signals.find(row => row.playerId === sender.id);
    const details = { playerName: (sender.name || "Игрок").slice(0, 100), color: safeColor(sender.color), priority: command.priority };
    if (previous) signals = signals.map(row => row.id === previous.id ? { ...row, ...details } : row);
    else {
      const signal: HandSignal = { id: command.id, playerId: sender.id, createdAt: now, ...details };
      signals = [...signals, signal];
    }
  } else if (command.type === "cancel") signals = signals.filter(row => row.playerId !== sender.id);
  else signals = signals.filter(row => row.id !== command.signalId);
  return { signals, processed: [...state.processed, command.id].slice(-128) };
}

export function hasNewAttention(before: HandSignal[], after: HandSignal[]) {
  return after.some(row => {
    const old = before.find(item => item.id === row.id);
    return !old || priorities[row.priority].rank > priorities[old.priority].rank;
  });
}
