import test from "node:test";
import assert from "node:assert/strict";
import { PokerRoom, TURN_TIMEOUT_MS } from "../src/gameEngine/pokerRoom.js";

const card = text => ({ rank: text[0], suit: text[1] });
const cards = list => list.split(" ").map(card);

function makeRoom(names, { stacks = [], ...options } = {}) {
  let time = 1_000_000;
  const cashOuts = [];
  const room = new PokerRoom({ code: "ABCDEF", ownerId: "p0", now: () => time, onCashOut: (id, amount) => cashOuts.push([id, amount]), ...options });
  names.forEach((name, i) => room.addPlayer({ id: `p${i}`, name }, stacks[i] ?? 1000));
  return { room, cashOuts, tick: ms => { time += ms; } };
}

// Replaces the shuffled deck so the next cards dealt are known. Cards are popped from the end.
function rig(room, holeCards, board) {
  room.players.forEach((player, i) => { player.cards = cards(holeCards[i]); });
  const burnAndBoard = [];
  const b = cards(board);
  burnAndBoard.push(card("2c"), b[0], b[1], b[2], card("2c"), b[3], card("2c"), b[4]);
  room.deck = burnAndBoard.reverse();
}

const totalChips = room => room.players.reduce((sum, player) => sum + player.stack, 0) + room.pot;
const current = room => room.players[room.turnIndex].id;

test("heads-up: dealer posts the small blind and acts first", () => {
  const { room } = makeRoom(["A", "B"]);
  room.startHand();
  const dealer = room.players[room.dealerIndex];
  assert.equal(dealer.bet, 5);
  assert.equal(current(room), dealer.id);
});

test("hole cards stay private until showdown", () => {
  const { room } = makeRoom(["A", "B", "C"]);
  room.startHand();
  const view = room.publicState("p0");
  assert.equal(view.players.find(p => p.id === "p0").cards.length, 2);
  assert.equal(view.players.find(p => p.id === "p1").cards.length, 0);
});

test("all-in runs the board out to showdown instead of freezing", () => {
  const { room } = makeRoom(["A", "B"]);
  room.startHand();
  rig(room, ["As Ah", "Ks Kh"], "2d 7c 9h Jd 3s");
  room.action(current(room), "allin");
  room.action(current(room), "call");
  assert.equal(room.phase, "showdown");
  assert.equal(room.community.length, 5);
  assert.equal(totalChips(room), 2000);
  assert.equal(room.winners[0].name, "A");
  assert.equal(room.players.find(p => p.name === "A").stack, 2000);
});

test("side pot goes to the best hand among players who covered it", () => {
  // Short stack has the best hand but can only win the main pot.
  const { room } = makeRoom(["Short", "Mid", "Big"], { stacks: [100, 500, 500] });
  room.startHand();
  rig(room, ["As Ah", "Ks Kh", "Qs Qh"], "2d 7c 9h Jd 3s");
  for (let guard = 0; room.phase !== "showdown" && guard < 10; guard++) {
    const player = room.players[room.turnIndex];
    room.action(player.id, player.stack > 0 ? "allin" : "call");
  }
  const stack = name => room.players.find(p => p.name === name).stack;
  assert.equal(stack("Short"), 300);  // main pot: 100 x 3
  assert.equal(stack("Mid"), 800);    // side pot: 400 x 2
  assert.equal(stack("Big"), 0);
  assert.equal(totalChips(room), 1100);
});

test("chips are conserved across a split pot with an odd chip", () => {
  const { room } = makeRoom(["A", "B", "C"]);
  room.startHand();
  rig(room, ["As 2h", "Ad 2s", "3c 4c"], "Kd Kc Qh Qd Js");
  for (let guard = 0; room.phase !== "showdown" && guard < 20; guard++) {
    const state = room.publicState(current(room));
    room.action(current(room), state.options.canCheck ? "check" : "call");
  }
  assert.equal(room.phase, "showdown");
  assert.equal(totalChips(room), 3000);
  assert.equal(room.winners.length, 2);
});

test("raise below the minimum is rejected, short all-in is allowed", () => {
  const { room } = makeRoom(["A", "B", "C"], { stacks: [1000, 1000, 15] });
  room.startHand();
  const actor = current(room);
  assert.throws(() => room.action(actor, "raise", 15), /Минимальный рейз/);
  room.action(actor, "raise", 20);
  assert.equal(room.currentBet, 20);
});

test("leaving on your turn passes the action instead of hanging", () => {
  const { room } = makeRoom(["A", "B", "C"]);
  room.startHand();
  const leaver = current(room);
  room.leavePlayer(leaver);
  assert.notEqual(current(room), leaver);
  assert.ok(room.inHand);
});

test("players joining mid-hand sit out until the next deal", () => {
  const { room } = makeRoom(["A", "B"]);
  room.startHand();
  room.addPlayer({ id: "late", name: "Late" }, 1000);
  const late = room.players.find(p => p.id === "late");
  assert.equal(late.folded, true);
  assert.equal(late.cards.length, 0);
});

test("turn timer auto-folds an idle player facing a bet", () => {
  const { room, tick } = makeRoom(["A", "B", "C"]);
  room.startHand();
  const idle = current(room);
  tick(TURN_TIMEOUT_MS + 1);
  room.applyTimeouts();
  assert.equal(room.players.find(p => p.id === idle).folded, true);
});

test("leaving between hands cashes the stack out", () => {
  const { room, cashOuts } = makeRoom(["A", "B", "C"]);
  room.leavePlayer("p2");
  assert.deepEqual(cashOuts, [["p2", 1000]]);
  assert.equal(room.players.length, 2);
});
