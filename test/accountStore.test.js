import test from "node:test";
import assert from "node:assert/strict";
import { createAccount, loginAccount } from "../src/gameEngine/accountStore.js";

test("account registration and login use nickname", () => {
  const unique = `poker_${Date.now()}`;
  const account = createAccount(unique, "secret123");
  assert.equal(account.username, `@${unique}`);
  assert.equal(account.provider, "account");
  assert.equal(loginAccount(unique, "secret123").id, account.id);
});

test("account login rejects wrong password", () => {
  assert.throws(() => loginAccount("missing_account", "secret123"));
});
