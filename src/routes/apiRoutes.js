import { Router } from "express";
import { issueToken, verifyTelegramInitData, verifyHttpToken } from "../middleware/auth.js";

const router = Router();

router.get("/health", (req, res) => res.json({ ok: true }));
router.get("/auth/me", verifyHttpToken, (req, res) => res.json({ user: req.user }));

router.post("/auth/telegram", (req, res, next) => {
  try {
    const user = verifyTelegramInitData(String(req.body.initData || ""));
    const profile = {
      id: `tg:${user.id}`,
      telegramId: String(user.id),
      displayName: user.username ? `@${user.username}` : [user.first_name, user.last_name].filter(Boolean).join(" ") || "Telegram player",
      username: user.username ? `@${user.username}` : null,
      avatarUrl: user.photo_url || null,
      provider: "telegram",
      name: user.username ? `@${user.username}` : [user.first_name, user.last_name].filter(Boolean).join(" ") || "Telegram player"
    };
    res.json({ token: issueToken(profile), user: profile });
  } catch (error) {
    next(Object.assign(error, { status: 401 }));
  }
});

router.post("/auth/netlify", async (req, res, next) => {
  try {
    const token = req.body.token || req.headers.authorization?.replace(/^Bearer\s+/i, "");
    if (!token) return res.status(401).json({ error: "Netlify session required" });
    const identityUrl = (process.env.NETLIFY_IDENTITY_URL ||
      (process.env.NETLIFY_SITE_URL ? `${process.env.NETLIFY_SITE_URL.replace(/\/$/, "")}/.netlify/identity` : "")).replace(/\/$/, "");
    if (!identityUrl) return res.status(503).json({ error: "Netlify Identity is not configured" });
    const response = await fetch(`${identityUrl}/user`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) return res.status(401).json({ error: "Invalid Netlify session" });
    const account = await response.json();
    const metadata = account.user_metadata || {};
    const profile = {
      id: `netlify:${account.id}`,
      displayName: metadata.full_name || account.email || "Player",
      username: metadata.username ? `@${String(metadata.username).replace(/^@/, "")}` : null,
      avatarUrl: metadata.avatar_url || account.avatar_url || null,
      provider: "netlify",
      email: account.email,
      name: metadata.full_name || metadata.username || account.email || "Player"
    };
    res.json({ token: issueToken(profile), user: profile });
  } catch (error) {
    next(Object.assign(error, { status: 401 }));
  }
});

export default router;
