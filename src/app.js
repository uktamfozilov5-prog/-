import express from "express";
import cors from "cors";
import helmet from "helmet";
import path from "node:path";
import { fileURLToPath } from "node:url";
import apiRoutes from "./routes/apiRoutes.js";
import roomRoutes from "./routes/roomRoutes.js";
import telegramRoutes from "./routes/telegramRoutes.js";
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
const allowedOrigins = (process.env.ALLOWED_ORIGINS || process.env.TELEGRAM_MINI_APP_ORIGIN || "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);
app.use(cors({
  credentials: true,
  origin(origin, callback) {
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.resolve(__dirname, "../public")));
app.get("*", (req, res) => {
  res.sendFile(path.resolve(__dirname, "../public/index.html"));
});
app.use(errorHandler);

export default app;
