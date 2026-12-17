import { Telegraf, Markup } from "telegraf";
import { createRoom } from "../gameEngine/roomStore.js";

let bot;

export function getTelegramBot() {
  return bot;
}

export function createTelegramBot() {
  if (bot) return bot;
  if (!process.env.BOT_TOKEN) return null;
  bot = new Telegraf(process.env.BOT_TOKEN);
  bot.start(async ctx => {
    const payload = ctx.startPayload?.trim().toUpperCase();
    const valid = /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(payload || "");
    if (valid) {
      const url = `${process.env.NETLIFY_SITE_URL || "http://localhost:3000"}?room=${payload}`;
      await ctx.reply(`Заходи в комнату ${payload}`, Markup.inlineKeyboard([
        [Markup.button.webApp("Играть за столом", url)]
      ]));
      return;
    }
    await ctx.reply("Добро пожаловать в FullHouse X.\nСоздайте комнату в приложении или откройте её по ID.", Markup.inlineKeyboard([
      [Markup.button.webApp("Открыть FullHouse X", process.env.NETLIFY_SITE_URL || "http://localhost:3000")]
    ]));
  });
  bot.command("room", async ctx => {
    const payload = ctx.message.text.split(/\s+/)[1]?.trim().toUpperCase();
    if (!payload || !/^[ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(payload)) {
      await ctx.reply("Использование: /room KMPQXZ");
      return;
    }
    const url = `${process.env.NETLIFY_SITE_URL || "http://localhost:3000"}?room=${payload}`;
    await ctx.reply(`Приглашение в комнату ${payload}`, Markup.inlineKeyboard([
      [Markup.button.webApp("Открыть стол", url)],
      [Markup.button.url("Пригласить друга", `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent("Присоединяйся к покеру!")}`)]
    ]));
  });
  bot.help(async ctx => ctx.reply("Команды:\n/start — открыть приложение\n/start KMPQXZ — зайти в комнату\n/room KMPQXZ — пригласить друзей\n/help — справка"));
  return bot;
}

export function initTelegramBot() {
  const telegramBot = createTelegramBot();
  if (!telegramBot) return null;
  if (process.env.TELEGRAM_WEBHOOK_URL) {
    telegramBot.telegram.setWebhook(process.env.TELEGRAM_WEBHOOK_URL, {
      secret_token: process.env.TELEGRAM_WEBHOOK_SECRET || undefined
    }).catch(error => console.error("Telegram webhook error:", error.message));
  } else {
    telegramBot.launch().catch(error => console.error("Telegram bot error:", error.message));
  }
  return telegramBot;
}
