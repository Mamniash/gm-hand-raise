import OBR from "@owlbear-rodeo/sdk";
import { COMMAND_CHANNEL, QUEUE_POPOVER, SIGNALS_KEY, TOOL_ID, VIEW_CHANNEL, outboxKey } from "./constants";
import { readQueue, emptyQueue, readCommand, applyCommand, hasNewAttention, priorities } from "./queue";
import { readOutbox, writeOutbox } from "./outbox";
import type { Identity } from "./types";

export async function startBackground() {
  const [id, connectionId, name, color, role] = await Promise.all([OBR.player.getId(), OBR.player.getConnectionId(), OBR.player.getName(), OBR.player.getColor(), OBR.player.getRole()]);
  let me: Identity = { id, connectionId, name, color, role };
  const key = outboxKey(OBR.room.id, id);
  let state = emptyQueue(), hidden = false, actionOpen = await OBR.action.isOpen().catch(() => false);
  let popup: { height: number; width: number } | null = null;
  let viewOperations = Promise.resolve(), queueOperations = Promise.resolve();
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

  function syncView() {
    viewOperations = viewOperations.catch(console.warn).then(async () => {
      const show = me.role === "GM" && state.signals.length > 0 && !hidden && !actionOpen;
      if (!show) {
        if (popup) await OBR.popover.close(QUEUE_POPOVER);
        popup = null;
        return;
      }
      const [viewportWidth, viewportHeight] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
      if (me.role !== "GM" || !state.signals.length || hidden || actionOpen) return;
      const width = Math.min(332, Math.max(220, viewportWidth - 24));
      const height = Math.min(355, Math.max(122, Math.min(66 + state.signals.length * 59, viewportHeight - 100)));
      if (!popup) {
        await OBR.popover.open({ id: QUEUE_POPOVER, url: "/?view=queue", width, height,
          anchorReference: "POSITION", anchorPosition: { left: viewportWidth / 2, top: 63 },
          anchorOrigin: { horizontal: "LEFT", vertical: "TOP" }, transformOrigin: { horizontal: "CENTER", vertical: "TOP" },
          disableClickAway: true, hidePaper: true, marginThreshold: 12 });
      } else {
        if (popup.width !== width) await OBR.popover.setWidth(QUEUE_POPOVER, width);
        if (popup.height !== height) await OBR.popover.setHeight(QUEUE_POPOVER, height);
      }
      popup = { width, height };
    }).catch(console.warn);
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

  function updateState(metadata: Record<string, unknown>) {
    const next = readQueue(metadata[SIGNALS_KEY]);
    if (hasNewAttention(state.signals, next.signals) || next.signals.length === 0) hidden = false;
    state = next;
    updateBadge();
    syncView();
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
  cleanup.push(OBR.broadcast.onMessage(VIEW_CHANNEL, ({ data, connectionId: sender }) => {
    if (sender !== connectionId || me.role !== "GM" || (data !== "show" && data !== "hide")) return;
    hidden = data === "hide";
    syncView();
  }));
  cleanup.push(OBR.action.onOpenChange(open => { actionOpen = open; syncView(); }));
  cleanup.push(OBR.player.onChange(player => {
    const changed = player.role !== me.role;
    me = player;
    if (changed) { hidden = false; updateBadge(); syncView(); }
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
