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
  const botToken = String(process.env.BOT_TOKEN || "").trim();
  if (!botToken) throw new Error("Telegram authentication is unavailable");
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  params.delete("hash");
  const entries = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculated = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  if (!/^[a-f0-9]{64}$/i.test(hash || "")) {
    throw new Error("Invalid Telegram signature");
  }
  const suppliedHash = Buffer.from(hash, "hex");
  const calculatedHash = Buffer.from(calculated, "hex");
  if (!crypto.timingSafeEqual(suppliedHash, calculatedHash)) {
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

export async function upsertTelegramUser(user) {
  let avatarUrl = user.photo_url || null;
  if (!avatarUrl) {
    const botToken = String(process.env.BOT_TOKEN || "").trim();
    if (botToken) {
      try {
        const photosResponse = await fetch(`https://api.telegram.org/bot${botToken}/getUserProfilePhotos?user_id=${encodeURIComponent(user.id)}&limit=1`);
        const photos = await photosResponse.json();
        const fileId = photos.result?.photos?.[0]?.[0]?.file_id;
        if (fileId) {
          const fileResponse = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`);
          const file = await fileResponse.json();
          if (file.result?.file_path) {
            avatarUrl = `https://api.telegram.org/file/bot${botToken}/${file.result.file_path}`;
          }
        }
      } catch {}
    }
  }
  const profile = {
    id: `tg:${user.id}`,
    telegramId: String(user.id),
    first_name: user.first_name || "",
    username: user.username ? `@${user.username}` : null,
    displayName: user.username ? `@${user.username}` : [user.first_name, user.last_name].filter(Boolean).join(" ") || "Telegram player",
    avatarUrl,
    provider: "telegram",
    name: user.username ? `@${user.username}` : [user.first_name, user.last_name].filter(Boolean).join(" ") || "Telegram player"
  };
  telegramUsers.set(profile.id, profile);
  return profile;
}
