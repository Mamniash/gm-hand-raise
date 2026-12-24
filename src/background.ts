import OBR from "@owlbear-rodeo/sdk";
import { COMMAND_CHANNEL, SIGNALS_KEY, TOOL_ID, outboxKey, muteKey } from "./constants";
import { readQueue, emptyQueue, readCommand, applyCommand, priorities, newAlerts } from "./queue";
import { readOutbox, writeOutbox } from "./outbox";
import type { Identity } from "./types";

export async function startBackground() {
  const [id, connectionId, name, color, role] = await Promise.all([OBR.player.getId(), OBR.player.getConnectionId(), OBR.player.getName(), OBR.player.getColor(), OBR.player.getRole()]);
  let me: Identity = { id, connectionId, name, color, role };
  const key = outboxKey(OBR.room.id, id);
  let state = emptyQueue();
  let queueOperations = Promise.resolve();
  let flushing = false, lastSent = 0, lastBadge = "";
  const cleanup: (() => void)[] = [];

  // Existing versions used a map tool. The new action lives in the extension bar.
  await OBR.tool.remove(TOOL_ID).catch(() => {});

  function updateBadge() {
    const ownIndex = state.signals.findIndex(signal => signal.playerId === id);
    const text = me.role === "GM" ? (state.signals.length ? String(state.signals.length) : "") : ownIndex < 0 ? "" : String(ownIndex + 1);
    const urgent = me.role === "GM" ? state.signals.reduce((highest, row) => Math.max(highest, priorities[row.priority].rank), 0) : ownIndex < 0 ? 0 : priorities[state.signals[ownIndex].priority].rank;
    const badgeColor = urgent === 2 ? priorities.urgent.color : urgent === 1 ? priorities.important.color : priorities.normal.color;
    const signature = `${text}/${badgeColor}`;
    if (signature === lastBadge) return;
    lastBadge = signature;
    void OBR.action.setBadgeText(text || undefined).catch(console.warn);
    if (text) void OBR.action.setBadgeBackgroundColor(badgeColor).catch(console.warn);
  }

  async function flush() {
    if (flushing) return;
    flushing = true;
    try {
      const old = readOutbox(key);
      const pending = old.filter(command => !state.processed.includes(command.id));
      if (pending.length !== old.length) writeOutbox(key, pending);
      if (pending.length && Date.now() - lastSent >= 900) {
        lastSent = Date.now();
        await OBR.broadcast.sendMessage(COMMAND_CHANNEL, pending[0], { destination: "ALL" });
      }
    } catch (error) { console.warn("Hand Raise pending command", error); }
    finally { flushing = false; }
  }

  let initialized = false;
  function updateState(metadata: Record<string, unknown>) {
    const next = readQueue(metadata[SIGNALS_KEY]);
    if (initialized && me.role === "GM" && localStorage.getItem(muteKey(id)) !== "1") {
      for (const priority of newAlerts(state, next)) {
        const sound = new Audio("/alerts/" + priority + ".mp3");
        sound.volume = 0.22;
        void sound.play().catch(error => console.warn("Hand Raise audio", error));
      }
    }
    initialized = true;
    state = next;
    updateBadge();
    void flush();
  }

  cleanup.push(OBR.broadcast.onMessage(COMMAND_CHANNEL, ({ data, connectionId: senderConnection }) => {
    const command = readCommand(data);
    if (!command || me.role !== "GM") return;
    queueOperations = queueOperations.catch(console.warn).then(async () => {
      const others = await OBR.party.getPlayers();
      const players = [me, ...others.filter(player => player.connectionId !== me.connectionId)];
      const gm = players.filter(player => player.role === "GM").sort((a, b) => a.id.localeCompare(b.id) || a.connectionId.localeCompare(b.connectionId))[0];
      const sender = players.find(player => player.connectionId === senderConnection);
      if (gm?.connectionId !== me.connectionId || !sender) return;
      const current = readQueue((await OBR.room.getMetadata())[SIGNALS_KEY]);
      const next = applyCommand(current, command, sender);
      if (next !== current) await OBR.room.setMetadata({ [SIGNALS_KEY]: next });
    }).catch(console.warn);
  }));
  cleanup.push(OBR.player.onChange(player => {
    const changed = player.role !== me.role;
    me = player;
    if (changed) updateBadge();
  }));
  let received = false;
  cleanup.push(OBR.room.onMetadataChange(metadata => { received = true; updateState(metadata); }));
  const initial = await OBR.room.getMetadata();
  if (!received) updateState(initial);
  const timer = window.setInterval(() => void flush(), 1200);
  const storage = (event: StorageEvent) => { if (event.key === key) void flush(); };
  window.addEventListener("storage", storage);
  window.addEventListener("pagehide", () => { window.clearInterval(timer); window.removeEventListener("storage", storage); cleanup.forEach(off => off()); }, { once: true });
}
