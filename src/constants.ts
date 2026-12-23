export const EXTENSION_ID = "com.gmhandraise.app";
export const SIGNALS_KEY = `${EXTENSION_ID}/signals`;
export const COMMAND_CHANNEL = `${EXTENSION_ID}/command`;
export const VIEW_CHANNEL = `${EXTENSION_ID}/view`;
export const QUEUE_POPOVER = `${EXTENSION_ID}/queue`;
export const TOOL_ID = `${EXTENSION_ID}/tool`;
export const outboxKey = (roomId: string, playerId: string) => `${EXTENSION_ID}/outbox/${roomId}/${playerId}`;
