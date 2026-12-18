import jwt from "jsonwebtoken";
import crypto from "node:crypto";

const telegramUsers = new Map();

export function issueToken(payload) {
  const secret = getJwtSecret();
  return jwt.sign(payload, secret, { expiresIn: "7d" });
}

function getJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === "production") throw new Error("JWT_SECRET is required");
  return "development-only-secret";
}

export function verifyHttpToken(req, res, next) {
  const header = req.headers.authorization;
  let token = header?.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) {
    token = req.headers.cookie?.split(";")
      .map(part => part.trim())
      .find(part => part.startsWith("tg_session="))
      ?.slice("tg_session=".length) || null;
  }
  if (!token) {
    return res.status(401).json({ error: "Authentication required" });
  }
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired session" });
  }
}

export const authMiddleware = verifyHttpToken;

export function verifySocketToken(token) {
  return jwt.verify(token, getJwtSecret());
}

export function verifyTelegramInitData(initData) {
  if (!process.env.BOT_TOKEN) throw new Error("Telegram bot is not configured");
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  params.delete("hash");
  const entries = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(process.env.BOT_TOKEN).digest();
  const calculated = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  if (!hash || Buffer.from(hash).length !== Buffer.from(calculated).length ||
      !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(calculated))) {
    throw new Error("Invalid Telegram signature");
  }
  const authDate = Number(params.get("auth_date"));
  const age = Date.now() / 1000 - authDate;
  if (!authDate || age < -60 || age > 86400) {
    throw new Error("Telegram login expired");
  }
  let user;
  try {
    user = JSON.parse(params.get("user") || "{}");
  } catch {
    throw new Error("Invalid Telegram user");
  }
  if (!/^\d+$/.test(String(user.id || ""))) throw new Error("Invalid Telegram user");
  return user;
}

export function upsertTelegramUser(user) {
  const profile = {
    id: `tg:${user.id}`,
    telegramId: String(user.id),
    first_name: user.first_name || "",
    username: user.username ? `@${user.username}` : null,
    displayName: user.username ? `@${user.username}` : [user.first_name, user.last_name].filter(Boolean).join(" ") || "Telegram player",
    avatarUrl: user.photo_url || null,
    provider: "telegram",
    name: user.username ? `@${user.username}` : [user.first_name, user.last_name].filter(Boolean).join(" ") || "Telegram player"
  };
  telegramUsers.set(profile.id, profile);
  return profile;
}
