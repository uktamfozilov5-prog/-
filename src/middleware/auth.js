import jwt from "jsonwebtoken";
import crypto from "node:crypto";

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
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required" });
  }
  try {
    const decoded = jwt.verify(header.slice(7), getJwtSecret());
    req.user = decoded;
    next();
  } catch (jwtError) {
    verifyNetlifyIdentity(header.slice(7))
      .then(user => {
        req.user = {
          id: `netlify:${user.id}`,
          displayName: user.user_metadata?.full_name || user.user_metadata?.username || user.email || "Player",
          username: user.user_metadata?.username ? `@${String(user.user_metadata.username).replace(/^@/, "")}` : null,
          avatarUrl: user.user_metadata?.avatar_url || user.avatar_url || null,
          provider: "netlify",
          name: user.user_metadata?.full_name || user.user_metadata?.username || user.email || "Player",
          email: user.email
        };
        next();
      })
      .catch(() => res.status(401).json({ error: "Invalid or expired session" }));
  }
}

async function verifyNetlifyIdentity(token) {
  const identityUrl = (process.env.NETLIFY_IDENTITY_URL ||
    (process.env.NETLIFY_SITE_URL ? `${process.env.NETLIFY_SITE_URL.replace(/\/$/, "")}/.netlify/identity` : "")).replace(/\/$/, "");
  if (!identityUrl) throw new Error("Netlify Identity is not configured");
  const response = await fetch(`${identityUrl}/user`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) throw new Error("Invalid Netlify Identity token");
  return response.json();
}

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
  if (!authDate || Math.abs(Date.now() / 1000 - authDate) > 86400) {
    throw new Error("Telegram login expired");
  }
  const user = JSON.parse(params.get("user") || "{}");
  if (!/^\d+$/.test(String(user.id || ""))) throw new Error("Invalid Telegram user");
  return user;
}
