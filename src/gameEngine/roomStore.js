import crypto from "node:crypto";
import { PokerRoom } from "./pokerRoom.js";
import { deposit, withdraw } from "./walletStore.js";

const rooms = globalThis.__FULLHOUSE_ROOMS__ || new Map();
globalThis.__FULLHOUSE_ROOMS__ = rooms;
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000;

export function generateRoomCode() {
  let code = "";
  for (let i = 0; i < 6; i++) code += ROOM_ALPHABET[crypto.randomInt(ROOM_ALPHABET.length)];
  return code;
}

export function isValidRoomCode(code) {
  return /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(String(code || "").toUpperCase());
}

function sweepEmptyRooms(now = Date.now()) {
  for (const [code, room] of rooms) {
    if (!room.players.length && now - (room.emptySince ?? now) > EMPTY_ROOM_TTL_MS) rooms.delete(code);
    if (!room.players.length) room.emptySince ??= now;
    else room.emptySince = undefined;
  }
}

function seat(room, user) {
  if (room.players.some(player => player.id === user.id)) return room.addPlayer(user);
  if (room.players.length >= room.maxPlayers) throw Object.assign(new Error("Комната заполнена"), { status: 400 });
  withdraw(user.id, room.startingStack);
  try {
    return room.addPlayer(user, room.startingStack);
  } catch (error) {
    deposit(user.id, room.startingStack);
    throw error;
  }
}

export function createRoom(owner, options = {}) {
  sweepEmptyRooms();
  let code;
  do code = generateRoomCode();
  while (rooms.has(code));
  const room = new PokerRoom({ code, ownerId: owner.id, ...options, onCashOut: deposit });
  seat(room, owner);
  rooms.set(code, room);
  return room;
}

export function getRoom(code) {
  const normalized = String(code || "").toUpperCase();
  if (!isValidRoomCode(normalized)) return null;
  return rooms.get(normalized) || null;
}

export function joinRoom(code, user) {
  const room = getRoom(code);
  if (!room) throw Object.assign(new Error("Комната не найдена"), { status: 404 });
  const player = seat(room, user);
  return { room, player };
}

export function rebuy(room, userId) {
  const player = room.players.find(candidate => candidate.id === userId);
  if (!player) throw Object.assign(new Error("Вы не сидите за этим столом"), { status: 403 });
  const amount = room.startingStack - player.stack;
  if (amount <= 0) throw Object.assign(new Error("У вас уже полный стек"), { status: 400 });
  withdraw(userId, amount);
  try {
    room.rebuy(userId, amount);
  } catch (error) {
    deposit(userId, amount);
    throw error;
  }
}

export function allRooms() {
  return rooms.values();
}
