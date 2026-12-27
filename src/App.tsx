import OBR from "@owlbear-rodeo/sdk";
import { useEffect, useRef, useState } from "react";
import type { Command, HandSignal, Priority, QueueState } from "./types";
import { emptyQueue, priorities, readQueue, safeColor } from "./queue";
import { SIGNALS_KEY, outboxKey, muteKey, isMuted } from "./constants";
import { readOutbox, writeOutbox } from "./outbox";
import "./App.css";

type Intent = { type: "raise"; priority: Priority } | { type: "cancel" } | { type: "resolve"; signalId: string };

function Symbol({ name }: { name: Priority | "check" | "sound" | "muted" }) {
  const paths = {
    normal: "M12 8v4m0 4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    important: "M12 8v4m0 4h.01M10.3 4.7 3.2 17a1.8 1.8 0 0 0 1.6 2.7h14.4a1.8 1.8 0 0 0 1.6-2.7L13.7 4.7a2 2 0 0 0-3.4 0Z",
    urgent: "m13 2-9 12h7l-1 8 10-12h-7l1-8Z",
    sound: "M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14",
    muted: "M3 9h4l5-4v14l-5-4H3zM16 10l5 5M21 10l-5 5",
    check: "m5 12 4 4L19 6",
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function QueueRow({ signal, position, disabled, resolve }: { signal: HandSignal; position: number; disabled: boolean; resolve?: () => void }) {
  return <div className={`queue-row ${signal.priority}`}>
    <span className="position">{position}</span>
    <span className="player-avatar" style={{ backgroundColor: safeColor(signal.color) }} aria-hidden="true">{(signal.playerName.trim()[0] || "?").toUpperCase()}</span>
    <strong title={signal.playerName}>{signal.playerName}</strong>
    <span className="priority-label"><Symbol name={signal.priority} />{priorities[signal.priority].label}</span>
    {resolve && <button className="icon complete" type="button" title={`Принять заявку — ${signal.playerName}`} aria-label={`Принять заявку — ${signal.playerName}`} disabled={disabled} onClick={resolve}><Symbol name="check" /></button>}
  </div>;
}

export default function App() {
  const [identity, setIdentity] = useState<{ id: string; role: "GM" | "PLAYER" }>();
  const [queue, setQueue] = useState<QueueState>(emptyQueue);
  const [commands, setCommands] = useState<Command[]>([]);
  const [savedMute, setSavedMute] = useState<string | null>(null);
  const [error, setError] = useState("");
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
      setSavedMute(localStorage.getItem(muteKey(id)));
      setIdentity({ id, role }); updateCommands(); applyTheme(theme); updateParty(players);
      if (!received) setQueue(readQueue(metadata[SIGNALS_KEY]));
    }).catch(error => { if (alive) setError(String(error)); });
    const storage = (event: StorageEvent) => {
      if (event.key === storageKey.current) updateCommands();
      if (event.key === muteKey(OBR.player.id)) setSavedMute(event.newValue);
    };
    window.addEventListener("storage", storage);
    return () => { alive = false; offQueue(); offTheme(); offParty(); offPlayer(); window.removeEventListener("storage", storage); };
  }, []);

  const pending = commands.filter(command => !queue.processed.includes(command.id));
  const own = queue.signals.find(signal => signal.playerId === identity?.id);
  const gm = identity?.role === "GM";
  const status = error || (pending.length && !hasMaster && !gm ? "Жду подключения мастера" : "");
  useEffect(() => {
    if (!identity) return;
    const rows = Math.min(5, queue.signals.length);
    // 9px padding on both sides, then an 8px gap and 37px rows separated by 4px.
    const height = 58 + (rows ? 8 + rows * 37 + (rows - 1) * 4 : 0) + (status ? 24 : 0);
    if (desiredSize.current === height) return;
    desiredSize.current = height;
    resizing.current = resizing.current.catch(console.warn).then(async () => {
      if (desiredSize.current === height) await OBR.action.setHeight(height);
    }).catch(console.warn);
  }, [identity, queue.signals.length, status]);
  function submit(intent: Intent) {
    if (!identity || !storageKey.current || pending.length) return;
    setError("");
    try {
      const command: Command = { ...intent, id: crypto.randomUUID(), playerId: identity.id };
      const next = [...readOutbox(storageKey.current).filter(command => !queue.processed.includes(command.id)), command];
      writeOutbox(storageKey.current, next); setCommands(next);
    } catch (error) { setError(String(error)); }
  }
  if (!identity) return <main className="surface loading">{error || "Загрузка…"}</main>;

  const muted = isMuted(identity.role, savedMute);
  return <main className="surface">
    <div className="priority-list" role="group" aria-label="Подать знак">
      {(Object.keys(priorities) as Priority[]).map(priority => {
        const selected = own?.priority === priority;
        return <button key={priority} className={"priority-button " + priority} type="button"
          aria-pressed={selected} title={selected ? "Нажми ещё раз, чтобы снять заявку" : priorities[priority].label}
          disabled={pending.length > 0}
          onClick={() => submit(selected ? { type: "cancel" } : { type: "raise", priority })}>
          <Symbol name={priority} />{priorities[priority].label}
        </button>;
      })}
      <button type="button" className="sound-toggle" aria-pressed={!muted}
        aria-label="Звук заявок" title={muted ? "Включить звук заявок" : "Отключить звук заявок"}
        onClick={() => {
          const next = muted ? "0" : "1";
          localStorage.setItem(muteKey(identity.id), next);
          setSavedMute(next);
        }}>
        <Symbol name={muted ? "muted" : "sound"} />
      </button>
    </div>
    {queue.signals.length > 0 && <div className="queue-list" aria-label="Заявки по срочности и времени поступления">
      {queue.signals.map((signal, index) => <QueueRow key={signal.id} signal={signal} position={index + 1}
        disabled={pending.length > 0} resolve={gm ? () => submit({ type: "resolve", signalId: signal.id }) : undefined} />)}
    </div>}
    {status && <div className="status" role="status">{status}</div>}
  </main>;
}
