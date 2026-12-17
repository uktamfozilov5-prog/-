import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../src/gameEngine/pokerEvaluator.js";

test("detects royal straight flush", () => {
  const result = evaluate([
    { rank: "A", suit: "S" }, { rank: "K", suit: "S" },
    { rank: "Q", suit: "S" }, { rank: "J", suit: "S" },
    { rank: "T", suit: "S" }, { rank: "2", suit: "D" }
  ]);
  assert.equal(result.category, 8);
  assert.equal(result.name, "Straight Flush");
});

test("detects full house", () => {
  const result = evaluate([
    { rank: "K", suit: "S" }, { rank: "K", suit: "H" },
    { rank: "K", suit: "D" }, { rank: "9", suit: "C" },
    { rank: "9", suit: "S" }
  ]);
  assert.equal(result.category, 6);
});
