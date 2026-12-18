import http from "node:http";
import { Server } from "socket.io";
import app from "./app.js";
import { initSocket } from "./realtime/socket.js";
import { initTelegramBot } from "./bot/index.js";

const port = Number(process.env.PORT) || 3000;
const server = http.createServer(app);
const allowedOrigins = (process.env.ALLOWED_ORIGINS || process.env.TELEGRAM_MINI_APP_ORIGIN || "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);
const io = new Server(server, {
  cors: {
    credentials: true,
    origin: allowedOrigins.length ? allowedOrigins : true
  }
});

initSocket(io);
initTelegramBot();

server.listen(port, () => {
  console.log(`Poker server listening on http://localhost:${port}`);
});

process.on("unhandledRejection", (error) => {
  console.error("Unhandled rejection:", error?.message || error);
});
import "dotenv/config";
