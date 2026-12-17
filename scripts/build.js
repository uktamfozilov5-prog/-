import fs from "node:fs";
import path from "node:path";

fs.mkdirSync("public", { recursive: true });
if (!fs.existsSync("public/index.html")) {
  fs.writeFileSync("public/index.html", "<!doctype html><title>Poker</title>");
}
console.log("Static frontend is ready.");
