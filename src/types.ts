export type HandSignal = {
  id: string;
  playerId: string;
  playerName: string;
  createdAt: number;
  status: "new" | "seen";
};

export type RoomMetadata = Record<string, unknown>;
