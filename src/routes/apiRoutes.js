import { Router } from "express";
import { issueToken, upsertTelegramUser, verifyTelegramInitData, verifyHttpToken } from "../middleware/auth.js";
import { createAccount, loginAccount } from "../gameEngine/accountStore.js";

const router = Router();

router.get("/health", (req, res) => res.json({ ok: true }));
router.get("/auth/me", verifyHttpToken, (req, res) => res.json({ user: req.user }));

router.post("/auth/register", (req, res, next) => {
  try {
    const user = createAccount(req.body.username, req.body.password);
    const token = issueToken(user);
    res.cookie("tg_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000
    });
    res.status(201).json({ token, user });
  } catch (error) {
    next(error);
  }
});

router.post("/auth/login", (req, res, next) => {
  try {
    const user = loginAccount(req.body.username, req.body.password);
    const token = issueToken(user);
    res.cookie("tg_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000
    });
    res.json({ token, user });
  } catch (error) {
    next(error);
  }
});

router.post("/auth/telegram", async (req, res, next) => {
  try {
    const telegramUser = verifyTelegramInitData(String(req.body.initData || ""));
    const profile = await upsertTelegramUser(telegramUser);
    const token = issueToken(profile);
    res.cookie("tg_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000
    });
    res.json({ token, user: profile });
  } catch (error) {
    next(Object.assign(error, { status: 401 }));
  }
});

export default router;
