import type { Identity } from "./types";

export const EXTENSION_ID = "com.gmhandraise.app";
export const SIGNALS_KEY = `${EXTENSION_ID}/signals`;
export const COMMAND_CHANNEL = `${EXTENSION_ID}/command`;
export const TOOL_ID = `${EXTENSION_ID}/tool`;
export const outboxKey = (roomId: string, playerId: string) => `${EXTENSION_ID}/outbox/${roomId}/${playerId}`;
export const muteKey = (playerId: string) => EXTENSION_ID + "/muted/" + playerId;

export function isMuted(role: Identity["role"], saved: string | null) {
  if (saved === "0") return false;
  if (saved === "1") return true;
  return role === "PLAYER";
}
