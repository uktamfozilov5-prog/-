import crypto from "node:crypto";

const accounts = globalThis.__FULLHOUSE_ACCOUNTS__ || new Map();
globalThis.__FULLHOUSE_ACCOUNTS__ = accounts;

function normalizeUsername(username) {
  return String(username || "").trim().replace(/^@/, "").toLowerCase();
}

function publicAccount(account) {
  return {
    id: account.id,
    username: `@${account.username}`,
    displayName: `@${account.username}`,
    name: `@${account.username}`,
    provider: "account",
    avatarUrl: null
  };
}

export function createAccount(username, password) {
  const normalized = normalizeUsername(username);
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(normalized)) {
    throw Object.assign(new Error("Никнейм должен содержать 3-24 буквы, цифры или _"), { status: 400 });
  }
  if (!/^[^\s]{6,64}$/.test(String(password || ""))) {
    throw Object.assign(new Error("Пароль должен содержать 6-64 символов"), { status: 400 });
  }
  if (accounts.has(normalized)) {
    throw Object.assign(new Error("Этот никнейм уже занят"), { status: 409 });
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const passwordHash = crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("hex");
  const account = { id: `local:${crypto.randomUUID()}`, username: normalized, passwordHash, salt };
  accounts.set(normalized, account);
  return publicAccount(account);
}

export function loginAccount(username, password) {
  const normalized = normalizeUsername(username);
  const account = accounts.get(normalized);
  if (!account || typeof password !== "string") throw Object.assign(new Error("Никнейм или пароль неверны"), { status: 401 });
  const passwordHash = crypto.pbkdf2Sync(password, account.salt, 120000, 32, "sha256").toString("hex");
  if (!crypto.timingSafeEqual(Buffer.from(passwordHash, "hex"), Buffer.from(account.passwordHash, "hex"))) {
    throw Object.assign(new Error("Никнейм или пароль неверны"), { status: 401 });
  }
  return publicAccount(account);
}
