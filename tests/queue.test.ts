import assert from "node:assert/strict";
import test from "node:test";
import { isMuted } from "../src/constants.ts";
import { applyCommand, emptyQueue, newAlerts, readCommand, readQueue } from "../src/queue.ts";
import type { Command, Identity } from "../src/types.ts";

const player = (id: string, role: Identity["role"] = "PLAYER"): Identity => ({ id, connectionId: id, name: id, color: "#123456", role });
const raise = (id: string, playerId: string, priority: "normal" | "important" | "urgent" = "normal"): Command => ({ id, playerId, type: "raise", priority });

test("changing priority preserves the arrival time and updates position", () => {
  const one = applyCommand(emptyQueue(), raise("1", "Anna"), player("Anna"), 100);
  const two = applyCommand(one, raise("2", "Boris", "urgent"), player("Boris"), 200);
  const three = applyCommand(two, raise("3", "Anna", "important"), player("Anna"), 300);
  assert.deepEqual(three.signals.map(row => [row.playerId, row.priority, row.createdAt]), [["Boris", "urgent", 200], ["Anna", "important", 100]]);
  assert.equal(three.signals[1].id, "1");
});
test("only a GM may resolve another player's request and an accepted command cannot be replayed", () => {
  const state = applyCommand(emptyQueue(), raise("1", "Anna"), player("Anna"));
  const invalid = { id: "2", playerId: "Boris", type: "resolve", signalId: "1" } as const;
  assert.equal(applyCommand(state, invalid, player("Boris")), state);
  assert.equal(applyCommand(state, raise("3", "Boris"), player("Anna")), state);
  const deduped = applyCommand(state, raise("1", "Anna"), player("Anna"));
  assert.equal(deduped, state);
  const resolved = applyCommand(state, { id: "4", playerId: "GM", type: "resolve", signalId: "1" }, player("GM", "GM"));
  assert.equal(resolved.signals.length, 0);
  assert.equal(applyCommand(resolved, raise("1", "Anna"), player("Anna")), resolved);
});
test("cancellation is limited to the sender and rejoining goes to the back", () => {
  let state = applyCommand(emptyQueue(), raise("1", "Anna"), player("Anna"));
  state = applyCommand(state, raise("2", "Boris"), player("Boris"));
  state = applyCommand(state, { id: "3", playerId: "Anna", type: "cancel" }, player("Anna"));
  state = applyCommand(state, raise("4", "Anna"), player("Anna"));
  assert.deepEqual(state.signals.map(row => row.playerId), ["Boris", "Anna"]);
  assert.equal(readCommand({ id: "oops", playerId: "a", type: "raise", priority: "other" }), undefined);
  assert.deepEqual(readQueue(null), emptyQueue());
});

test("priority comes first, then oldest within each group, including restored queues", () => {
  let state = emptyQueue();
  const levels = ["normal", "important", "urgent", "normal", "urgent", "important"] as const;
  levels.forEach((level, index) => {
    const id = String(index);
    state = applyCommand(state, raise(id, id, level), player(id), index);
  });
  const expected = ["2", "4", "1", "5", "0", "3"];
  assert.deepEqual(state.signals.map(row => row.id), expected);
  assert.deepEqual(readQueue({ signals: [...state.signals].reverse() }).signals.map(row => row.id), expected);
  state = applyCommand(state, raise("7", "0", "urgent"), player("0"), 10);
  assert.deepEqual(state.signals.map(row => row.id), ["0", "2", "4", "1", "5", "3"]);
});

test("alerts only accompany new requests and increases in priority", () => {
  const initial = applyCommand(emptyQueue(), raise("1", "Anna"), player("Anna"));
  const urgent = applyCommand(initial, raise("2", "Anna", "urgent"), player("Anna"));
  const second = applyCommand(urgent, raise("3", "Boris", "important"), player("Boris"));
  assert.deepEqual(newAlerts(emptyQueue(), initial), ["normal"]);
  assert.deepEqual(newAlerts(initial, urgent), ["urgent"]);
  assert.deepEqual(newAlerts(urgent, second), ["important"]);
  assert.deepEqual(newAlerts(second, second), []);
  assert.deepEqual(newAlerts(urgent, initial), []);
  assert.deepEqual(newAlerts(second, emptyQueue()), []);
});

test("sound uses role defaults until a participant saves a preference", () => {
  assert.equal(isMuted("GM", null), false);
  assert.equal(isMuted("PLAYER", null), true);
  for (const role of ["GM", "PLAYER"] as const) {
    assert.equal(isMuted(role, "0"), false);
    assert.equal(isMuted(role, "1"), true);
  }
});
