import assert from "node:assert/strict";
import test from "node:test";
import { applyCommand, emptyQueue, hasNewAttention, readCommand, readQueue } from "../src/queue.ts";
import type { Command, Identity } from "../src/types.ts";

const player = (id: string, role: Identity["role"] = "PLAYER"): Identity => ({ id, connectionId: id, name: id, color: "#123456", role });
const raise = (id: string, playerId: string, priority: "normal" | "important" | "urgent" = "normal"): Command => ({ id, playerId, type: "raise", priority });

test("queue keeps arrival order and changing priority preserves the original place", () => {
  const one = applyCommand(emptyQueue(), raise("1", "Anna"), player("Anna"), 100);
  const two = applyCommand(one, raise("2", "Boris", "urgent"), player("Boris"), 200);
  const three = applyCommand(two, raise("3", "Anna", "important"), player("Anna"), 300);
  assert.deepEqual(three.signals.map(row => [row.playerId, row.priority, row.createdAt]), [["Anna", "important", 100], ["Boris", "urgent", 200]]);
  assert.equal(three.signals[0].id, "1");
  assert.equal(hasNewAttention(two.signals, three.signals), true);
  assert.equal(hasNewAttention(three.signals, two.signals), false);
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
  state = applyCommand(state, raise("4", "Anna", "urgent"), player("Anna"));
  assert.deepEqual(state.signals.map(row => row.playerId), ["Boris", "Anna"]);
  assert.equal(readCommand({ id: "oops", playerId: "a", type: "raise", priority: "other" }), undefined);
  assert.deepEqual(readQueue(null), emptyQueue());
});
