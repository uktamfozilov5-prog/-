import { Router } from "express";
import crypto from "node:crypto";
import { createTelegramBot } from "../bot/telegramBot.js";
import { fetchTelegramAvatar } from "../middleware/auth.js";

const router = Router();

const sameSecret = (a, b) => {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

router.post("/webhook", async (req, res) => {
  if (process.env.TELEGRAM_WEBHOOK_SECRET && !sameSecret(req.get("x-telegram-bot-api-secret-token"), process.env.TELEGRAM_WEBHOOK_SECRET)) {
    return res.status(401).json({ error: "Invalid Telegram webhook secret" });
  }
  const bot = createTelegramBot();
  if (!bot) return res.status(503).json({ error: "Telegram bot token is missing" });
  try {
    await bot.handleUpdate(req.body);
    res.sendStatus(200);
  } catch (error) {
    console.error("Telegram update failed:", error.message);
    res.status(500).json({ error: "Telegram update could not be processed" });
  }
});

router.get("/avatar/:id", async (req, res) => {
  try {
    const avatar = await fetchTelegramAvatar(req.params.id);
    if (!avatar) return res.sendStatus(404);
    res.set({ "Content-Type": avatar.type, "Cache-Control": "public, max-age=3600" }).send(avatar.body);
  } catch {
    res.sendStatus(502);
  }
});

export default router;
