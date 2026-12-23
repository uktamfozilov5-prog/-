import express from "express";
import cors from "cors";
import helmet from "helmet";
import path from "node:path";
import { fileURLToPath } from "node:url";
import apiRoutes from "./routes/apiRoutes.js";
import roomRoutes from "./routes/roomRoutes.js";
import telegramRoutes from "./routes/telegramRoutes.js";
import walletRoutes from "./routes/walletRoutes.js";
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
const allowedOrigins = [
  process.env.ALLOWED_ORIGINS,
  process.env.TELEGRAM_MINI_APP_ORIGIN,
  process.env.NETLIFY_SITE_URL,
  process.env.VERCEL_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL
].join(",")
  .split(",")
  .map(origin => origin.trim())
  .flatMap(origin => origin ? [origin, origin.startsWith("http") ? origin : `https://${origin}`] : [])
  .filter(Boolean);
app.use(cors({
  credentials: true,
  origin(origin, callback) {
    const normalizedOrigin = origin?.replace(/\/$/, "");
    const vercelOrigin = normalizedOrigin?.startsWith("https://") && normalizedOrigin.endsWith(".vercel.app");
    if (!normalizedOrigin || allowedOrigins.length === 0 || allowedOrigins.includes(normalizedOrigin) || vercelOrigin) {
      callback(null, true);
    } else {
      callback(new Error("Origin not allowed"));
    }
  }
}));
app.use(express.json({ limit: "100kb" }));

app.use("/api", apiRoutes);
app.use("/api/rooms", roomRoutes);
app.use("/api/telegram", telegramRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.resolve(__dirname, "../public"), { maxAge: "1h", setHeaders(res, file) { if (/\.(html|js|css)$/.test(file)) res.setHeader("Cache-Control", "no-cache"); } }));
// On serverless hosts there is no Socket.IO server; answer 404 so the client falls back to polling.
app.get("/socket.io/*", (req, res) => res.sendStatus(404));
app.get("*", (req, res) => {
  res.sendFile(path.resolve(__dirname, "../public/index.html"));
});
app.use(errorHandler);

export default app;
