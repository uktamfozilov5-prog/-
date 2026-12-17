import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifyTelegramInitData } from "../src/middleware/auth.js";

test("Telegram initData signature is verified", () => {
  process.env.BOT_TOKEN = "123456:test-secret";
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: "test",
    user: JSON.stringify({ id: 42, username: "FullHouseUser", first_name: "Alex" })
  });
  const entries = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  const checkString = entries.map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(process.env.BOT_TOKEN).digest();
  const hash = crypto.createHmac("sha256", secret).update(checkString).digest("hex");
  params.set("hash", hash);
  const user = verifyTelegramInitData(params.toString());
  assert.equal(user.username, "FullHouseUser");
});
