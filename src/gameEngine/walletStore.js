import crypto from "node:crypto";

// Play-money chip wallets. In-memory: fine for one server process; use a database for production.
const wallets = globalThis.__FULLHOUSE_WALLETS__ || new Map();
globalThis.__FULLHOUSE_WALLETS__ = wallets;

export const STARTING_BALANCE = 5000;
export const SPIN_COOLDOWN_MS = 4 * 60 * 60 * 1000;

// Wheel segments, clockwise from the top. `weight` controls how often each prize lands.
export const WHEEL = [
  { prize: 500, weight: 22 },
  { prize: 1000, weight: 18 },
  { prize: 250, weight: 24 },
  { prize: 2500, weight: 8 },
  { prize: 750, weight: 20 },
  { prize: 5000, weight: 3 },
  { prize: 400, weight: 22 },
  { prize: 10000, weight: 1 },
];

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function wallet(userId) {
  let entry = wallets.get(userId);
  if (!entry) {
    entry = { balance: STARTING_BALANCE, lastSpinAt: 0 };
    wallets.set(userId, entry);
  }
  return entry;
}

export function getWallet(userId, now = Date.now()) {
  const entry = wallet(userId);
  const nextSpinAt = entry.lastSpinAt ? entry.lastSpinAt + SPIN_COOLDOWN_MS : 0;
  return { balance: entry.balance, nextSpinAt, canSpin: now >= nextSpinAt, wheel: WHEEL.map(segment => segment.prize) };
}

export function withdraw(userId, amount) {
  const entry = wallet(userId);
  if (!Number.isInteger(amount) || amount <= 0) throw fail("Некорректная сумма");
  if (entry.balance < amount) throw fail(`Недостаточно фишек на счёте: нужно ${amount}, есть ${entry.balance}. Крутаните Фортуну!`);
  entry.balance -= amount;
  return entry.balance;
}

export function deposit(userId, amount) {
  if (amount > 0) wallet(userId).balance += amount;
}

export function spin(userId, now = Date.now()) {
  const entry = wallet(userId);
  if (entry.lastSpinAt && now < entry.lastSpinAt + SPIN_COOLDOWN_MS) {
    throw fail("Фортуна ещё отдыхает — загляните позже", 429);
  }
  const total = WHEEL.reduce((sum, segment) => sum + segment.weight, 0);
  let roll = crypto.randomInt(total);
  let index = 0;
  while (roll >= WHEEL[index].weight) roll -= WHEEL[index++].weight;
  entry.lastSpinAt = now;
  entry.balance += WHEEL[index].prize;
  return { index, prize: WHEEL[index].prize, ...getWallet(userId, now) };
}
