import { Router } from "express";
import { createTelegramBot } from "../bot/telegramBot.js";

const router = Router();
router.post("/webhook", async (req, res) => {
  if (process.env.TELEGRAM_WEBHOOK_SECRET) {
    const supplied = req.get("x-telegram-bot-api-secret-token");
    if (supplied !== process.env.TELEGRAM_WEBHOOK_SECRET) {
      return res.status(401).json({ error: "Invalid Telegram webhook secret" });
    }
  }
  const bot = createTelegramBot();
  if (!bot) return res.status(503).json({ error: "Telegram bot is not configured" });
  try {
    await bot.handleUpdate(req.body);
    res.sendStatus(200);
  } catch (error) {
    res.status(500).json({ error: "Telegram update could not be processed" });
  }
});

export default router;
