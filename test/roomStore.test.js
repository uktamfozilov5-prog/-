import test from "node:test";
import assert from "node:assert/strict";
import { generateRoomCode, isValidRoomCode } from "../src/gameEngine/roomStore.js";

test("room IDs contain exactly six uppercase letters without I or O", () => {
  for (let i = 0; i < 100; i++) {
    const code = generateRoomCode();
    assert.equal(code.length, 6);
    assert.equal(isValidRoomCode(code), true);
  }
});
