import crypto from "node:crypto";
import { evaluate, compareEvaluations } from "./pokerEvaluator.js";

const suits = ["S", "H", "D", "C"];
const ranks = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];

export function createDeck() {
  const deck = suits.flatMap(suit => ranks.map(rank => ({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export class PokerRoom {
  constructor({ code, ownerId, smallBlind = 5, bigBlind = 10, maxPlayers = 6, startingStack = 1000 }) {
    this.code = code;
    this.ownerId = ownerId;
    this.smallBlind = smallBlind;
    this.bigBlind = bigBlind;
    this.maxPlayers = maxPlayers;
    this.startingStack = startingStack;
    this.players = [];
    this.phase = "waiting";
    this.community = [];
    this.deck = [];
    this.pot = 0;
    this.currentBet = 0;
    this.dealerIndex = -1;
    this.turnIndex = -1;
    this.roundContribution = 0;
    this.dealerComment = "Waiting for two real players";
    this.chat = [];
  }

  addPlayer(user) {
    if (!user?.id || !user?.name) throw Object.assign(new Error("Invalid user"), { status: 400 });
    if (this.players.length >= this.maxPlayers) throw Object.assign(new Error("Room is full"), { status: 400 });
    if (this.players.some(player => player.id === user.id)) return this.players.find(player => player.id === user.id);
    const player = {
      id: user.id,
      name: String(user.name).slice(0, 24),
      stack: this.startingStack,
      cards: [],
      bet: 0,
      contributed: 0,
      folded: false,
      allIn: false,
      connected: true
    };
    this.players.push(player);
    return player;
  }

  startHand() {
    const active = this.players.filter(player => player.stack > 0 && player.connected);
    if (active.length < 2) throw Object.assign(new Error("Для начала нужны минимум 2 реальных игрока"), { status: 400 });
    for (const player of this.players) {
      Object.assign(player, { cards: [], bet: 0, contributed: 0, folded: player.stack <= 0, allIn: player.stack <= 0 });
    }
    this.deck = createDeck();
    this.community = [];
    this.pot = 0;
    this.currentBet = 0;
    this.phase = "preflop";
    this.winners = null;
    this.dealerIndex = (this.dealerIndex + 1) % this.players.length;
    for (let i = 0; i < 2; i++) {
      for (let s = 0; s < this.players.length; s++) {
        if (!this.players[s].folded) this.players[s].cards.push(this.deck.pop());
      }
    }
    const sb = this.nextActive(this.dealerIndex);
    const bb = this.nextActive(sb);
    this.postBlind(sb, this.smallBlind);
    this.postBlind(bb, this.bigBlind);
    this.currentBet = this.bigBlind;
    this.turnIndex = this.nextActive(bb);
    this.setDealerComment("The hand has started. Betting: Pre-Flop.");
  }

  postBlind(index, amount) {
    const player = this.players[index];
    const paid = Math.min(amount, player.stack);
    player.stack -= paid;
    player.bet = paid;
    player.contributed += paid;
    this.pot += paid;
    if (player.stack === 0) player.allIn = true;
  }

  nextActive(index) {
    for (let i = 1; i <= this.players.length; i++) {
      const candidate = (index + i) % this.players.length;
      if (!this.players[candidate].folded && this.players[candidate].stack >= 0) return candidate;
    }
    return index;
  }

  action(userId, action, amount = 0) {
    if (this.phase === "waiting" || this.phase === "showdown") throw Object.assign(new Error("No active hand"), { status: 400 });
    const index = this.players.findIndex(player => player.id === userId);
    if (index !== this.turnIndex) throw Object.assign(new Error("It is not your turn"), { status: 400 });
    const player = this.players[index];
    if (player.folded || player.allIn) throw Object.assign(new Error("Player cannot act"), { status: 400 });

    amount = Math.floor(Number(amount) || 0);
    if (action === "fold") {
      player.folded = true;
    } else if (action === "check") {
      if (player.bet !== this.currentBet) throw Object.assign(new Error("Cannot check"), { status: 400 });
    } else if (action === "call") {
      const needed = this.currentBet - player.bet;
      const paid = Math.min(needed, player.stack);
      this.pay(index, paid);
    } else if (action === "bet" || action === "raise") {
      const requested = action === "bet" ? amount : player.bet + amount;
      if (!Number.isInteger(requested) || requested < this.currentBet + this.bigBlind) {
        throw Object.assign(new Error("Invalid bet size"), { status: 400 });
      }
      const totalNeeded = requested - player.bet;
      if (totalNeeded > player.stack) throw Object.assign(new Error("Not enough chips"), { status: 400 });
      this.pay(index, totalNeeded);
      this.currentBet = requested;
      this.players.forEach((p, i) => {
        if (i !== index && !p.folded) p.acted = false;
      });
    } else {
      throw Object.assign(new Error("Unknown action"), { status: 400 });
    }
    player.acted = true;
    if (this.countActive() === 1) return this.finishHand();
    this.advanceTurn();
    return this.publicState();
  }

  pay(index, amount) {
    const player = this.players[index];
    amount = Math.min(amount, player.stack);
    player.stack -= amount;
    player.bet += amount;
    player.contributed += amount;
    this.pot += amount;
    if (player.stack === 0) player.allIn = true;
  }

  countActive() {
    return this.players.filter(player => !player.folded && player.stack >= 0).length;
  }

  advanceTurn() {
    const start = this.turnIndex;
    let next = this.nextActive(start);
    let checked = 0;
    while (checked < this.players.length) {
      const p = this.players[next];
      if (!p.folded && !p.allIn && (!p.acted || p.bet < this.currentBet)) break;
      next = this.nextActive(next);
      checked++;
    }
    if (checked >= this.players.length) return this.advanceStreet();
    this.turnIndex = next;
  }

  advanceStreet() {
    for (const player of this.players) {
      player.bet = 0;
      player.acted = false;
    }
    this.currentBet = 0;
    if (this.phase === "preflop") {
      this.community.push(this.deck.pop(), this.deck.pop(), this.deck.pop());
      this.phase = "flop";
      this.setDealerComment("The Flop is on the table.");
    } else if (this.phase === "flop") {
      this.community.push(this.deck.pop());
      this.phase = "turn";
      this.setDealerComment("The Turn is on the table.");
    } else if (this.phase === "turn") {
      this.community.push(this.deck.pop());
      this.phase = "river";
      this.setDealerComment("The River is on the table.");
    } else {
      return this.finishHand();
    }
    this.turnIndex = this.nextActive(this.dealerIndex);
  }

  finishHand() {
    const contenders = this.players.filter(player => !player.folded);
    let winners = contenders;
    if (contenders.length > 1) {
      let best = evaluate([...contenders[0].cards, ...this.community]);
      winners = [contenders[0]];
      for (const player of contenders.slice(1)) {
        const result = evaluate([...player.cards, ...this.community]);
        const comparison = compareEvaluations(result, best);
        if (comparison > 0) {
          best = result;
          winners = [player];
        } else if (comparison === 0) {
          winners.push(player);
        }
      }
    }
    this.distributePot(winners);
    this.pot = 0;
    this.phase = "showdown";
    this.setDealerComment(winners.length === 1 ? `${winners[0].name} wins the pot` : "The pot is split");
    this.winners = winners.map(winner => ({ id: winner.id, name: winner.name, hand: evaluate([...winner.cards, ...this.community]).name }));
    return this.publicState();
  }

  distributePot(winners) {
    const levels = [...new Set(this.players.map(player => player.contributed).filter(Boolean))].sort((a, b) => a - b);
    let covered = 0;
    let remainingPot = this.pot;
    for (const level of levels) {
      const increment = level - covered;
      if (increment <= 0) continue;
      const eligibleCount = this.players.filter(player => player.contributed >= level && !player.folded).length;
      const potPart = increment * this.players.filter(player => player.contributed >= level).length;
      const eligible = winners.filter(winner => winner.contributed >= level);
      if (eligible.length && eligibleCount > 0) {
        const share = Math.floor(potPart / eligible.length);
        for (const winner of eligible) winner.stack += share;
      }
      remainingPot -= potPart;
      covered = level;
    }
  }

  setDealerComment(message) {
    this.dealerComment = message;
    this.chat.push({ from: "Baby John", text: message, at: Date.now() });
    if (this.chat.length > 30) this.chat.shift();
  }

  leavePlayer(userId) {
    const player = this.players.find(candidate => candidate.id === userId);
    if (!player) return false;
    if (["preflop", "flop", "turn", "river"].includes(this.phase)) {
      player.connected = false;
      player.folded = true;
      this.setDealerComment(`${player.name} покинул активную раздачу`);
      if (this.countActive() === 1) this.finishHand();
      return true;
    }
    this.players = this.players.filter(candidate => candidate.id !== userId);
    return true;
  }

  publicState(viewerId) {
    return {
      code: this.code,
      phase: this.phase,
      community: this.community,
      pot: this.pot,
      currentBet: this.currentBet,
      turnPlayerId: this.turnIndex >= 0 ? this.players[this.turnIndex]?.id : null,
      dealerPlayerId: this.dealerIndex >= 0 ? this.players[this.dealerIndex]?.id : null,
      winners: this.winners || null,
      dealerComment: this.dealerComment,
      chat: this.chat,
      players: this.players.map(player => ({
        id: player.id,
        name: player.name,
        stack: player.stack,
        bet: player.bet,
        folded: player.folded,
        allIn: player.allIn,
        cards: player.id === viewerId || this.phase === "showdown" ? player.cards : []
      }))
    };
  }
}
