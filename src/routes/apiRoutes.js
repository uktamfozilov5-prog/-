import { Router } from "express";
import { issueToken, verifyTelegramInitData, verifyHttpToken } from "../middleware/auth.js";
import { createAccount, loginAccount } from "../gameEngine/accountStore.js";

const router = Router();

router.get("/health", (req, res) => res.json({ ok: true }));
router.get("/auth/me", verifyHttpToken, (req, res) => res.json({ user: req.user }));

router.post("/auth/register", (req, res, next) => {
  try {
    const user = createAccount(req.body.username, req.body.password);
    res.status(201).json({ token: issueToken(user), user });
  } catch (error) {
    next(error);
  }
});

router.post("/auth/login", (req, res, next) => {
  try {
    const user = loginAccount(req.body.username, req.body.password);
    res.json({ token: issueToken(user), user });
  } catch (error) {
    next(error);
  }
});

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

export default router;
