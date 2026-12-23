export type Priority = "normal" | "important" | "urgent";
export type HandSignal = {
  id: string;
  playerId: string;
  playerName: string;
  color: string;
  priority: Priority;
  createdAt: number;
};
export type QueueState = { signals: HandSignal[]; processed: string[] };
export type Command = { id: string; playerId: string } & (
  { type: "raise"; priority: Priority } | { type: "cancel" } | { type: "resolve"; signalId: string }
);
export type Identity = { id: string; connectionId: string; name: string; color: string; role: "GM" | "PLAYER" };
