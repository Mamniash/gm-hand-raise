import type { Command, HandSignal, Identity, Priority, QueueState } from "./types";

export const priorities = {
  normal: { label: "Обычная", color: "#b99af4", rank: 0 },
  important: { label: "Важная", color: "#efb958", rank: 1 },
  urgent: { label: "Срочная", color: "#ff7b88", rank: 2 },
} satisfies Record<Priority, { label: string; color: string; rank: number }>;

export const emptyQueue = (): QueueState => ({ signals: [], processed: [] });
const string = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 160;
export const isPriority = (value: unknown): value is Priority => typeof value === "string" && Object.hasOwn(priorities, value);
export const safeColor = (value: string) => /^#[0-9a-f]{3,8}$/i.test(value) ? value : "#b99af4";

function compareSignals(a: HandSignal, b: HandSignal) {
  return priorities[b.priority].rank - priorities[a.priority].rank || a.createdAt - b.createdAt;
}

export function readQueue(value: unknown): QueueState {
  if (!value || typeof value !== "object") return emptyQueue();
  const state = value as QueueState;
  return {
    signals: Array.isArray(state.signals) ? state.signals.filter(row => row && string(row.id) && string(row.playerId) &&
      typeof row.playerName === "string" && typeof row.color === "string" && isPriority(row.priority) && Number.isSafeInteger(row.createdAt) && row.createdAt >= 0 && row.createdAt <= 8640000000000000).sort(compareSignals) : [],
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

// Changing priority preserves the original arrival time.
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
  return { signals: signals.sort(compareSignals), processed: [...state.processed, command.id].slice(-128) };
}

export function newAlerts(previous: QueueState, next: QueueState): Priority[] {
  return next.signals.filter(signal => {
    const old = previous.signals.find(row => row.id === signal.id);
    return !old || priorities[signal.priority].rank > priorities[old.priority].rank;
  }).map(signal => signal.priority);
}
