import crypto from "node:crypto";
import { evaluate, compareEvaluations } from "./pokerEvaluator.js";

const suits = ["S", "H", "D", "C"];
const ranks = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];
const BETTING_PHASES = ["preflop", "flop", "turn", "river"];
export const TURN_TIMEOUT_MS = 45_000;
export const IDLE_TIMEOUT_MS = 90_000;
export const NEXT_HAND_DELAY_MS = 7_000;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export function createDeck() {
  const deck = suits.flatMap(suit => ranks.map(rank => ({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export class PokerRoom {
  constructor({ code, ownerId, smallBlind = 5, bigBlind = 10, maxPlayers = 6, startingStack = 1000, now = Date.now, onCashOut = () => {} }) {
    this.onCashOut = onCashOut;
    this.code = code;
    this.ownerId = ownerId;
    this.smallBlind = smallBlind;
    this.bigBlind = bigBlind;
    this.maxPlayers = maxPlayers;
    this.startingStack = startingStack;
    this.now = now;
    this.players = [];
    this.phase = "waiting";
    this.community = [];
    this.deck = [];
    this.pot = 0;
    this.currentBet = 0;
    this.minRaise = bigBlind;
    this.dealerIndex = -1;
    this.turnIndex = -1;
    this.turnStartedAt = null;
    this.handNumber = 0;
    this.winners = null;
    this.dealerComment = "Ждём минимум двух игроков";
    this.chat = [];
  }

  get inHand() {
    return BETTING_PHASES.includes(this.phase);
  }

  // buyIn: chips the player brings to the table (taken from their wallet by the caller).
  addPlayer(user, buyIn = this.startingStack) {
    if (!user?.id || !user?.name) throw fail("Invalid user");
    const existing = this.players.find(player => player.id === user.id);
    if (existing) {
      existing.connected = true;
      existing.lastSeen = this.now();
      return existing;
    }
    if (this.players.length >= this.maxPlayers) throw fail("Комната заполнена");
    const player = {
      id: user.id,
      name: String(user.name).slice(0, 24),
      avatarUrl: typeof user.avatarUrl === "string" && user.avatarUrl.startsWith("/api/") ? user.avatarUrl : null,
      stack: buyIn,
      cards: [],
      bet: 0,
      contributed: 0,
      // Players who join mid-hand sit out until the next deal.
      folded: this.inHand,
      sittingOut: this.inHand,
      allIn: false,
      acted: false,
      connected: true,
      lastSeen: this.now()
    };
    this.players.push(player);
    if (this.inHand) this.setDealerComment(`${player.name} сядет за стол со следующей раздачи`);
    return player;
  }

  touch(userId) {
    const player = this.players.find(candidate => candidate.id === userId);
    if (player) {
      player.lastSeen = this.now();
      player.connected = true;
    }
  }

  startHand() {
    if (this.inHand) throw fail("Раздача уже идёт");
    // Drop players who left or went idle between hands.
    this.cashOutWhere(player => !player.connected || this.now() - player.lastSeen >= IDLE_TIMEOUT_MS);
    const active = this.players.filter(player => player.stack > 0);
    if (active.length < 2) throw fail("Для начала нужны минимум 2 игрока с фишками");

    for (const player of this.players) {
      const out = player.stack <= 0;
      Object.assign(player, { cards: [], bet: 0, contributed: 0, folded: out, sittingOut: out, allIn: false, acted: false });
    }
    this.deck = createDeck();
    this.community = [];
    this.pot = 0;
    this.winners = null;
    this.handNumber += 1;
    this.phase = "preflop";
    this.dealerIndex = this.nextIndex(this.dealerIndex, player => !player.sittingOut);

    for (let round = 0; round < 2; round++) {
      for (const player of this.players) if (!player.sittingOut) player.cards.push(this.deck.pop());
    }

    // Heads-up: the dealer posts the small blind and acts first pre-flop.
    const headsUp = active.length === 2;
    const sb = headsUp ? this.dealerIndex : this.nextIndex(this.dealerIndex, player => !player.sittingOut);
    const bb = this.nextIndex(sb, player => !player.sittingOut);
    this.postBlind(sb, this.smallBlind);
    this.postBlind(bb, this.bigBlind);
    this.currentBet = this.bigBlind;
    this.minRaise = this.bigBlind;
    this.setDealerComment(`Раздача №${this.handNumber}. Блайнды ${this.smallBlind}/${this.bigBlind}.`);
    this.setTurn(this.nextIndex(bb, player => this.canAct(player)), bb);
    return this.publicState();
  }

  postBlind(index, amount) {
    this.pay(index, amount);
  }

  pay(index, amount) {
    const player = this.players[index];
    const paid = Math.max(0, Math.min(amount, player.stack));
    player.stack -= paid;
    player.bet += paid;
    player.contributed += paid;
    this.pot += paid;
    if (player.stack === 0) player.allIn = true;
    return paid;
  }

  canAct(player) {
    return !player.folded && !player.allIn && !player.sittingOut;
  }

  // Next seat after `index` (wrapping) whose player matches `predicate`.
  nextIndex(index, predicate) {
    for (let i = 1; i <= this.players.length; i++) {
      const candidate = (index + i + this.players.length) % this.players.length;
      if (predicate(this.players[candidate])) return candidate;
    }
    return -1;
  }

  setTurn(index, fallbackIndex) {
    this.turnIndex = index;
    this.turnStartedAt = this.now();
    // Nobody left who can act (everyone else is all-in): run the board out.
    if (index === -1 || this.bettingRoundComplete()) {
      this.turnIndex = fallbackIndex ?? -1;
      this.advanceStreet();
    }
  }

  countContenders() {
    return this.players.filter(player => !player.folded).length;
  }

  bettingRoundComplete() {
    const actors = this.players.filter(player => this.canAct(player));
    if (actors.length === 0) return true;
    const everyoneMatched = actors.every(player => player.acted && player.bet === this.currentBet);
    // A single player facing no bet from anyone who can still respond has nothing to do.
    if (actors.length === 1 && actors[0].bet >= this.currentBet) return true;
    return everyoneMatched;
  }

  toCall(player) {
    return Math.max(0, Math.min(this.currentBet - player.bet, player.stack));
  }

  action(userId, action, amount = 0) {
    this.applyTimeouts();
    if (!this.inHand) throw fail("Сейчас нет активной раздачи");
    const index = this.players.findIndex(player => player.id === userId);
    if (index === -1) throw fail("Вы не сидите за этим столом", 403);
    if (index !== this.turnIndex) throw fail("Сейчас не ваш ход");
    const player = this.players[index];
    if (!this.canAct(player)) throw fail("Вы не можете ходить");
    player.lastSeen = this.now();

    const target = Math.floor(Number(amount) || 0);
    switch (action) {
      case "fold":
        player.folded = true;
        this.setDealerComment(`${player.name}: фолд`);
        break;
      case "check":
        if (player.bet !== this.currentBet) throw fail("Чек невозможен — нужно уравнять ставку");
        this.setDealerComment(`${player.name}: чек`);
        break;
      case "call": {
        const paid = this.pay(index, this.toCall(player));
        this.setDealerComment(paid ? `${player.name}: колл ${paid}` : `${player.name}: чек`);
        break;
      }
      case "bet":
      case "raise":
      case "allin": {
        const maxTotal = player.bet + player.stack;
        // All-in that doesn't exceed the current bet is just a (short) call.
        if (action === "allin" && maxTotal <= this.currentBet) {
          this.pay(index, player.stack);
          this.setDealerComment(`${player.name}: олл-ин ${player.bet}`);
          break;
        }
        const total = action === "allin" ? maxTotal : target;
        if (!Number.isInteger(total) || total <= this.currentBet) throw fail("Ставка должна быть больше текущей");
        if (total > maxTotal) throw fail("Недостаточно фишек");
        const raiseSize = total - this.currentBet;
        const fullRaise = raiseSize >= this.minRaise;
        // A short all-in is allowed; any other raise must be at least the previous raise size.
        if (!fullRaise && total !== maxTotal) throw fail(`Минимальный рейз — до ${this.currentBet + this.minRaise}`);
        this.pay(index, total - player.bet);
        if (fullRaise) {
          this.minRaise = raiseSize;
          // A full raise re-opens the action for everyone else.
          for (const other of this.players) if (other !== player && this.canAct(other)) other.acted = false;
        }
        this.currentBet = total;
        this.setDealerComment(player.allIn ? `${player.name}: олл-ин ${total}` : `${player.name}: рейз до ${total}`);
        break;
      }
      default:
        throw fail("Неизвестное действие");
    }
    player.acted = true;

    if (this.countContenders() === 1) return this.finishHand();
    this.advanceTurn();
    return this.publicState(userId);
  }

  advanceTurn() {
    if (this.bettingRoundComplete()) return this.advanceStreet();
    this.setTurn(this.nextIndex(this.turnIndex, player => this.canAct(player) && (!player.acted || player.bet < this.currentBet)));
  }

  advanceStreet() {
    for (const player of this.players) {
      player.bet = 0;
      player.acted = false;
    }
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    const names = { preflop: ["flop", 3, "Флоп"], flop: ["turn", 1, "Тёрн"], turn: ["river", 1, "Ривер"] };
    const next = names[this.phase];
    if (!next) return this.finishHand();
    const [phase, count, label] = next;
    this.deck.pop(); // burn card
    for (let i = 0; i < count; i++) this.community.push(this.deck.pop());
    this.phase = phase;
    this.setDealerComment(`${label} на столе`);

    const actors = this.players.filter(player => this.canAct(player));
    if (actors.length < 2) return this.advanceStreet();
    this.turnIndex = this.nextIndex(this.dealerIndex, player => this.canAct(player));
    this.turnStartedAt = this.now();
  }

  finishHand() {
    const contenders = this.players.filter(player => !player.folded);
    const showdown = contenders.length > 1;
    if (showdown) while (this.community.length < 5) this.community.push(this.deck.pop());
    const results = new Map(contenders.map(player => [player.id, showdown ? evaluate([...player.cards, ...this.community]) : null]));
    const payouts = this.distributePot(contenders, results);

    this.pot = 0;
    this.phase = "showdown";
    this.turnIndex = -1;
    this.turnStartedAt = null;
    this.showdownAt = this.now();
    this.showdownIds = new Set(showdown ? contenders.map(player => player.id) : []);
    const winnerIds = [...payouts.entries()].filter(([, won]) => won > 0).map(([id]) => id);
    this.winners = winnerIds.map(id => {
      const player = this.players.find(candidate => candidate.id === id);
      return { id, name: player.name, amount: payouts.get(id), hand: results.get(id)?.name || null };
    });
    const best = this.winners[0];
    this.setDealerComment(this.winners.length === 1
      ? `${best.name} забирает ${best.amount}${best.hand ? ` — ${translateHand(best.hand)}` : ""}`
      : `Банк делят: ${this.winners.map(winner => winner.name).join(", ")}`);
    // Players who left during the hand get their chips back now.
    this.cashOutWhere(player => !player.connected);
    return this.publicState();
  }

  cashOutWhere(predicate) {
    const leaving = this.players.filter(predicate);
    for (const player of leaving) {
      if (player.stack > 0) this.onCashOut(player.id, player.stack);
      player.stack = 0;
    }
    if (!leaving.length) return;
    const dealer = this.players[this.dealerIndex];
    this.players = this.players.filter(player => !leaving.includes(player));
    this.dealerIndex = dealer && this.players.includes(dealer) ? this.players.indexOf(dealer) : Math.min(this.dealerIndex, this.players.length - 1);
    if (!this.players.some(player => player.id === this.ownerId) && this.players[0]) this.ownerId = this.players[0].id;
  }

  // Top up between hands; the caller has already taken `amount` from the wallet.
  rebuy(userId, amount) {
    if (this.inHand) throw fail("Докупиться можно между раздачами");
    const player = this.players.find(candidate => candidate.id === userId);
    if (!player) throw fail("Вы не сидите за этим столом", 403);
    player.stack += amount;
    player.sittingOut = false;
    this.setDealerComment(`${player.name} докупился на ${amount}`);
  }

  // Builds main and side pots from contribution levels and awards each to its best eligible hand.
  distributePot(contenders, results) {
    const payouts = new Map();
    const levels = [...new Set(this.players.map(player => player.contributed).filter(Boolean))].sort((a, b) => a - b);
    let previous = 0;
    let leftover = 0;
    for (const level of levels) {
      const contributors = this.players.filter(player => player.contributed >= level);
      const potPart = (level - previous) * contributors.length + leftover;
      previous = level;
      const eligible = contenders.filter(player => player.contributed >= level);
      if (!eligible.length) {
        // Only folded players reached this level; carry it to the next pot (or the last pot's winners).
        leftover = potPart;
        continue;
      }
      leftover = 0;
      this.awardPot(potPart, eligible, results, payouts);
    }
    if (leftover) this.awardPot(leftover, contenders, results, payouts);
    return payouts;
  }

  awardPot(amount, eligible, results, payouts) {
    let winners = [eligible[0]];
    for (const player of eligible.slice(1)) {
      const a = results.get(player.id);
      const b = results.get(winners[0].id);
      const comparison = a && b ? compareEvaluations(a, b) : 0;
      if (comparison > 0) winners = [player];
      else if (comparison === 0) winners.push(player);
    }
    const share = Math.floor(amount / winners.length);
    let remainder = amount - share * winners.length;
    // Odd chips go to the first winner left of the dealer.
    const ordered = [...winners].sort((a, b) => this.seatDistance(a) - this.seatDistance(b));
    for (const winner of ordered) {
      const won = share + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder--;
      winner.stack += won;
      payouts.set(winner.id, (payouts.get(winner.id) || 0) + won);
    }
  }

  seatDistance(player) {
    const index = this.players.indexOf(player);
    return (index - this.dealerIndex - 1 + this.players.length) % this.players.length;
  }

  // Lazily auto-acts for players who ran out of time (works without background timers, e.g. serverless).
  applyTimeouts() {
    // Deal the next hand automatically a few seconds after showdown.
    if (this.phase === "showdown" && this.now() - this.showdownAt >= NEXT_HAND_DELAY_MS) {
      this.showdownAt = Infinity;
      const ready = this.players.filter(player => player.stack > 0 && player.connected && this.now() - player.lastSeen < IDLE_TIMEOUT_MS);
      if (ready.length >= 2) {
        try { this.startHand(); } catch { /* not enough players */ }
      } else {
        this.setDealerComment("Ждём игроков с фишками для следующей раздачи");
      }
      return;
    }
    if (!this.inHand || this.turnIndex < 0) return;
    const player = this.players[this.turnIndex];
    if (!player || this.now() - this.turnStartedAt < TURN_TIMEOUT_MS) return;
    const action = player.bet === this.currentBet ? "check" : "fold";
    this.turnStartedAt = this.now(); // prevents re-entry while auto-acting
    this.setDealerComment(`${player.name} не успел — автоматический ${action === "check" ? "чек" : "фолд"}`);
    this.action(player.id, action);
  }

  leavePlayer(userId) {
    const index = this.players.findIndex(candidate => candidate.id === userId);
    if (index === -1) return false;
    const player = this.players[index];
    if (this.inHand && !player.folded) {
      player.folded = true;
      player.connected = false;
      this.setDealerComment(`${player.name} покинул раздачу`);
      if (this.countContenders() === 1) this.finishHand();
      else if (index === this.turnIndex) this.advanceTurn();
      else if (this.bettingRoundComplete()) this.advanceStreet();
      return true;
    }
    if (this.inHand) {
      player.connected = false;
      return true;
    }
    const wasOwner = this.ownerId === userId;
    this.cashOutWhere(candidate => candidate === player);
    if (wasOwner && this.players[0]) this.setDealerComment(`Теперь стол ведёт ${this.players[0].name}`);
    return true;
  }

  setDealerComment(message) {
    this.dealerComment = message;
    this.chat.push({ from: "Baby John", text: message, at: this.now() });
    if (this.chat.length > 30) this.chat.shift();
  }

  publicState(viewerId) {
    this.applyTimeouts();
    const me = this.players.find(player => player.id === viewerId);
    const myTurn = me && this.players[this.turnIndex] === me && this.inHand;
    return {
      code: this.code,
      ownerId: this.ownerId,
      serverTime: this.now(),
      startingStack: this.startingStack,
      nextHandAt: this.phase === "showdown" && Number.isFinite(this.showdownAt) ? this.showdownAt + NEXT_HAND_DELAY_MS : null,
      phase: this.phase,
      handNumber: this.handNumber,
      community: this.community,
      pot: this.pot + 0,
      currentBet: this.currentBet,
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      maxPlayers: this.maxPlayers,
      turnPlayerId: this.turnIndex >= 0 && this.inHand ? this.players[this.turnIndex]?.id : null,
      turnEndsAt: this.turnStartedAt && this.inHand ? this.turnStartedAt + TURN_TIMEOUT_MS : null,
      dealerPlayerId: this.dealerIndex >= 0 ? this.players[this.dealerIndex]?.id : null,
      winners: this.winners,
      dealerComment: this.dealerComment,
      chat: this.chat,
      options: myTurn ? {
        toCall: this.toCall(me),
        canCheck: me.bet === this.currentBet,
        minRaiseTo: Math.min(this.currentBet + this.minRaise, me.bet + me.stack),
        maxRaiseTo: me.bet + me.stack
      } : null,
      players: this.players.map(player => ({
        id: player.id,
        name: player.name,
        avatarUrl: player.avatarUrl,
        stack: player.stack,
        bet: player.bet,
        folded: player.folded,
        allIn: player.allIn,
        sittingOut: player.sittingOut,
        connected: player.connected,
        hasCards: player.cards.length > 0 && !player.folded,
        // Only your own cards, plus hands that reached showdown, are revealed.
        cards: player.id === viewerId || (this.phase === "showdown" && this.showdownIds?.has(player.id)) ? player.cards : []
      }))
    };
  }
}

const HAND_NAMES = {
  "Straight Flush": "стрит-флеш", "Four of a Kind": "каре", "Full House": "фулл-хаус", Flush: "флеш",
  Straight: "стрит", "Three of a Kind": "сет", "Two Pair": "две пары", "One Pair": "пара", "High Card": "старшая карта"
};
export const translateHand = name => HAND_NAMES[name] || name;
