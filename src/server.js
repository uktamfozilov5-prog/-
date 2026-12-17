import http from "node:http";
import { Server } from "socket.io";
import app from "./app.js";
import { initSocket } from "./realtime/socket.js";
import { initTelegramBot } from "./bot/index.js";

const port = Number(process.env.PORT) || 3000;
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.ALLOWED_ORIGINS?.split(",") || true, credentials: true }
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
