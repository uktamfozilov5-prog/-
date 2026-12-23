import { Telegraf, Markup } from "telegraf";
import { createRoom, getRoom, isValidRoomCode } from "../gameEngine/roomStore.js";
import { getWallet } from "../gameEngine/walletStore.js";

let bot;

const siteUrl = () => (process.env.NETLIFY_SITE_URL || process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");
const roomUrl = code => `${siteUrl()}/?room=${code}`;

// Telegram only opens Mini Apps over HTTPS; locally fall back to a plain link in the text.
function openButton(label, url) {
  return url.startsWith("https://") ? [Markup.button.webApp(label, url)] : [];
}

function keyboard(rows) {
  const filtered = rows.filter(row => row.length);
  return filtered.length ? Markup.inlineKeyboard(filtered) : {};
}

const playerFrom = ctx => ({
  id: `tg:${ctx.from.id}`,
  name: ctx.from.username ? `@${ctx.from.username}` : ctx.from.first_name || "Игрок"
});

export function getTelegramBot() {
  return bot;
}

export function createTelegramBot() {
  if (bot) return bot;
  if (!process.env.BOT_TOKEN) return null;
  bot = new Telegraf(process.env.BOT_TOKEN);

  bot.start(async ctx => {
    const payload = ctx.startPayload?.trim().toUpperCase();
    if (isValidRoomCode(payload)) {
      const url = roomUrl(payload);
      await ctx.reply(`🃏 Тебя ждут за столом ${payload}${url.startsWith("https") ? "" : `\n${url}`}`, keyboard([openButton("🎲 Сесть за стол", url)]));
      return;
    }
    await ctx.reply(
      "♠️ FullHouse X — покер с друзьями прямо в Telegram.\n\n" +
      "🎡 Крути Колесо Фортуны и забирай бесплатные фишки\n" +
      "🃏 /new — создать стол и позвать друзей\n" +
      "💰 /balance — твой счёт" + (siteUrl().startsWith("https") ? "" : `\n\n${siteUrl()}`),
      keyboard([openButton("🎰 Открыть FullHouse X", siteUrl())])
    );
  });

  bot.command("new", async ctx => {
    try {
      const room = createRoom(playerFrom(ctx));
      const url = roomUrl(room.code);
      await ctx.reply(
        `✅ Стол ${room.code} создан. Блайнды ${room.smallBlind}/${room.bigBlind}, бай-ин ${room.startingStack}.\nПерешли это сообщение друзьям!${url.startsWith("https") ? "" : `\n${url}`}`,
        keyboard([
          openButton("🎲 Открыть стол", url),
          [Markup.button.url("📨 Пригласить друга", `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(`Сыграем в покер? Стол ${room.code}`)}`)]
        ])
      );
    } catch (error) {
      await ctx.reply(`❌ ${error.message}`);
    }
  });

  bot.command("room", async ctx => {
    const code = ctx.message.text.split(/\s+/)[1]?.trim().toUpperCase();
    if (!isValidRoomCode(code)) return ctx.reply("Использование: /room KMPQXZ");
    const room = getRoom(code);
    if (!room) return ctx.reply("😕 Такого стола нет. Создай новый: /new");
    const url = roomUrl(code);
    await ctx.reply(
      `🃏 Стол ${code}: ${room.players.length}/${room.maxPlayers} игроков${url.startsWith("https") ? "" : `\n${url}`}`,
      keyboard([
        openButton("🎲 Открыть стол", url),
        [Markup.button.url("📨 Пригласить друга", `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(`Присоединяйся к покеру! Стол ${code}`)}`)]
      ])
    );
  });

  bot.command("balance", async ctx => {
    const wallet = getWallet(`tg:${ctx.from.id}`);
    const spinText = wallet.canSpin ? "🎡 Фортуна готова — крути в приложении!" : `🎡 Фортуна будет доступна в ${new Date(wallet.nextSpinAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
    await ctx.reply(`💰 На счёте: ${wallet.balance.toLocaleString("ru-RU")} фишек\n${spinText}`, keyboard([openButton("🎰 Открыть", siteUrl())]));
  });

  bot.help(ctx => ctx.reply(
    "Команды:\n/start — открыть приложение\n/new — создать стол\n/room KMPQXZ — пригласить в стол\n/balance — баланс фишек\n/help — справка"
  ));

  bot.catch(error => console.error("Telegram bot error:", error.message));
  return bot;
}

export function initTelegramBot() {
  const telegramBot = createTelegramBot();
  if (!telegramBot) {
    console.log("BOT_TOKEN не задан — Telegram-бот выключен, сайт работает без него.");
    return null;
  }
  telegramBot.telegram.setMyCommands([
    { command: "start", description: "Открыть FullHouse X" },
    { command: "new", description: "Создать стол" },
    { command: "room", description: "Пригласить в стол" },
    { command: "balance", description: "Баланс фишек" },
  ]).catch(() => {});
  if (process.env.TELEGRAM_WEBHOOK_URL) {
    telegramBot.telegram.setWebhook(process.env.TELEGRAM_WEBHOOK_URL, {
      secret_token: process.env.TELEGRAM_WEBHOOK_SECRET || undefined
    }).catch(error => console.error("Telegram webhook error:", error.message));
  } else {
    telegramBot.launch().catch(error => console.error("Telegram bot error:", error.message));
    const stop = () => telegramBot.stop();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  }
  return telegramBot;
}
