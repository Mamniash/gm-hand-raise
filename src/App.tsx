import OBR from "@owlbear-rodeo/sdk";
import { useEffect, useRef, useState } from "react";
import type { Command, HandSignal, Priority, QueueState } from "./types";
import { emptyQueue, priorities, readQueue, safeColor } from "./queue";
import { SIGNALS_KEY, VIEW_CHANNEL, outboxKey } from "./constants";
import { readOutbox, writeOutbox } from "./outbox";
import "./App.css";

type View = "action" | "queue";
type Intent = { type: "raise"; priority: Priority } | { type: "cancel" } | { type: "resolve"; signalId: string };

function Symbol({ name }: { name: Priority | "check" | "close" | "pin" | "hand" | "back" }) {
  const paths = {
    normal: "M12 8v4m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    important: "M12 8v4m0 4h.01M10.3 4.7 3.2 17a1.8 1.8 0 0 0 1.6 2.7h14.4a1.8 1.8 0 0 0 1.6-2.7L13.7 4.7a2 2 0 0 0-3.4 0Z",
    urgent: "m13 2-9 12h7l-1 8 10-12h-7l1-8Z",
    check: "m5 12 4 4L19 6",
    close: "m6 6 12 12M18 6 6 18",
    pin: "M16 3 21 8l-3 1-4 5-1 4-7-7 4-1 5-4 1-3ZM9 15l-6 6",
    hand: "M7 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6a6 6 0 0 1-6 6h-2a5 5 0 0 1-4-2l-4-5a1.5 1.5 0 0 1 2-2l2 2",
    back: "m15 6-6 6 6 6",
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function QueueRow({ signal, position, disabled, resolve }: { signal: HandSignal; position: number; disabled: boolean; resolve: () => void }) {
  return <div className={`queue-row ${signal.priority}`}>
    <span className="position">{position}</span>
    <span className="player-avatar" style={{ backgroundColor: safeColor(signal.color) }} aria-hidden="true">{(signal.playerName.trim()[0] || "?").toUpperCase()}</span>
    <div className="request-detail">
      <strong title={signal.playerName}>{signal.playerName}</strong>
      <span className="priority-label"><Symbol name={signal.priority} />{priorities[signal.priority].label}</span>
    </div>
    <time title={new Date(signal.createdAt).toLocaleTimeString("ru-RU")} dateTime={new Date(signal.createdAt).toISOString()}>{new Date(signal.createdAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</time>
    <button className="icon complete" type="button" title={`Принять заявку — ${signal.playerName}`} aria-label={`Принять заявку — ${signal.playerName}`} disabled={disabled} onClick={resolve}><Symbol name="check" /></button>
  </div>;
}

export default function App({ view }: { view: View }) {
  const [identity, setIdentity] = useState<{ id: string; role: "GM" | "PLAYER" }>();
  const [queue, setQueue] = useState<QueueState>(emptyQueue);
  const [commands, setCommands] = useState<Command[]>([]);
  const [error, setError] = useState("");
  const [requestView, setRequestView] = useState(false);
  const [hasMaster, setHasMaster] = useState(true);
  const storageKey = useRef("");
  const desiredSize = useRef(0);
  const resizing = useRef(Promise.resolve());

  useEffect(() => {
    let alive = true, received = false;
    function applyTheme(theme: Awaited<ReturnType<typeof OBR.theme.getTheme>>) {
      const root = document.documentElement;
      root.dataset.theme = theme.mode.toLowerCase();
      root.style.colorScheme = theme.mode === "LIGHT" ? "light" : "dark";
      const variables = { "--paper": theme.background.paper, "--text": theme.text.primary, "--muted": theme.text.secondary, "--accent": theme.primary.main, "--accent-text": theme.primary.contrastText };
      for (const [key, value] of Object.entries(variables)) root.style.setProperty(key, value);
    }
    function updateCommands() { if (storageKey.current) setCommands(readOutbox(storageKey.current)); }
    function updateParty(players: Awaited<ReturnType<typeof OBR.party.getPlayers>>) { setHasMaster(players.some(player => player.role === "GM")); }
    const offQueue = OBR.room.onMetadataChange(metadata => { received = true; setQueue(readQueue(metadata[SIGNALS_KEY])); });
    const offTheme = OBR.theme.onChange(applyTheme);
    const offParty = OBR.party.onChange(updateParty);
    const offPlayer = OBR.player.onChange(player => setIdentity({ id: player.id, role: player.role }));
    void Promise.all([OBR.player.getId(), OBR.player.getRole(), OBR.room.getMetadata(), OBR.theme.getTheme(), OBR.party.getPlayers()]).then(([id, role, metadata, theme, players]) => {
      if (!alive) return;
      storageKey.current = outboxKey(OBR.room.id, id);
      setIdentity({ id, role }); updateCommands(); applyTheme(theme); updateParty(players);
      if (!received) setQueue(readQueue(metadata[SIGNALS_KEY]));
    }).catch(error => { if (alive) setError(String(error)); });
    const storage = (event: StorageEvent) => { if (event.key === storageKey.current) updateCommands(); };
    window.addEventListener("storage", storage);
    return () => { alive = false; offQueue(); offTheme(); offParty(); offPlayer(); window.removeEventListener("storage", storage); };
  }, []);

  const pending = commands.filter(command => !queue.processed.includes(command.id));
  const ownIndex = queue.signals.findIndex(signal => signal.playerId === identity?.id);
  const own = ownIndex < 0 ? undefined : queue.signals[ownIndex];
  const gm = identity?.role === "GM";
  const showQueue = gm && !requestView;
  useEffect(() => {
    if (view !== "action" || !identity) return;
    const base = showQueue ? (queue.signals.length ? Math.min(350, 108 + 58 * queue.signals.length) : 132) : own ? 330 : 240;
    const height = base + (error || (!showQueue && pending.length) ? 18 : 0);
    if (desiredSize.current === height) return;
    desiredSize.current = height;
    resizing.current = resizing.current.catch(console.warn).then(async () => {
      if (desiredSize.current === height) await OBR.action.setHeight(height);
    }).catch(console.warn);
  }, [view, identity, showQueue, queue.signals.length, own, error, pending.length]);
  function submit(intent: Intent) {
    if (!identity || !storageKey.current || pending.length) return;
    setError("");
    try {
      const command: Command = { ...intent, id: crypto.randomUUID(), playerId: identity.id };
      const next = [...readOutbox(storageKey.current).filter(command => !queue.processed.includes(command.id)), command];
      writeOutbox(storageKey.current, next); setCommands(next);
    } catch (error) { setError(String(error)); }
  }
  async function viewQueue(show: boolean) {
    try {
      await OBR.broadcast.sendMessage(VIEW_CHANNEL, show ? "show" : "hide", { destination: "LOCAL" });
      if (show) await OBR.action.close();
    } catch (error) { setError(String(error)); }
  }
  if (!identity) return <main className="surface loading">{error || "Загрузка…"}</main>;
  if (view === "queue" && !gm) return null;

  return <main className={`surface ${view === "queue" ? "floating" : "action"}`}>
    <header className="header">
      <div className="heading"><span className="heading-icon"><Symbol name={showQueue ? "hand" : gm ? "back" : "hand"} /></span><h1>{showQueue ? "Очередь заявок" : "Подать знак"}</h1>{showQueue && <span className="count">{queue.signals.length}</span>}</div>
      {view === "queue" ? <button className="icon" type="button" title="Скрыть очередь" aria-label="Скрыть очередь" onClick={() => void viewQueue(false)}><Symbol name="close" /></button> : gm &&
        <button className="icon" type="button" title={requestView ? "Вернуться к очереди" : "Подать свою заявку"} aria-label={requestView ? "Вернуться к очереди" : "Подать свою заявку"} onClick={() => setRequestView(!requestView)}><Symbol name={requestView ? "back" : "hand"} /></button>}
    </header>
    {showQueue ? <>
      <div className="queue-list" aria-label="Заявки по порядку поступления">
        {queue.signals.length ? queue.signals.map((signal, index) => <QueueRow key={signal.id} signal={signal} position={index + 1} disabled={pending.length > 0} resolve={() => submit({ type: "resolve", signalId: signal.id })} />) : <div className="empty">Очередь пуста</div>}
      </div>
      {view === "action" && queue.signals.length > 0 && <button className="pin-button" type="button" onClick={() => void viewQueue(true)}><Symbol name="pin" />Показать очередь на экране</button>}
    </> : <>
      {own && <div className={`own-status ${own.priority}`}><span className="signal-dot" /><span>Твоя заявка <strong>№ {ownIndex + 1}</strong></span><span className="own-priority">{priorities[own.priority].label}</span></div>}
      <div className="priority-list">
        {(Object.keys(priorities) as Priority[]).map(priority => <button key={priority} className={`priority-button ${priority} ${own?.priority === priority ? "selected" : ""}`} type="button" aria-pressed={own?.priority === priority} disabled={pending.length > 0 || own?.priority === priority} onClick={() => submit({ type: "raise", priority })}>
          <span className="priority-symbol"><Symbol name={priority} /></span><span className="priority-copy"><strong>{priorities[priority].label}</strong><small>{priorities[priority].note}</small></span>{own?.priority === priority && <Symbol name="check" />}
        </button>)}
      </div>
      {own && <button className="cancel" type="button" disabled={pending.length > 0} onClick={() => submit({ type: "cancel" })}>Отменить заявку</button>}
    </>}
    {(error || (!showQueue && pending.length > 0)) && <div className="status" role="status">{error || (hasMaster || gm ? "Отправляю…" : "Заявка будет отправлена, когда мастер подключится")}</div>}
  </main>;
}
