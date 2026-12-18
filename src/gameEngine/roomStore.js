import crypto from "node:crypto";
import { PokerRoom } from "./pokerRoom.js";

const rooms = globalThis.__FULLHOUSE_ROOMS__ || new Map();
globalThis.__FULLHOUSE_ROOMS__ = rooms;
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

export function generateRoomCode() {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[crypto.randomInt(ROOM_ALPHABET.length)];
  }
  return code;
}

export function isValidRoomCode(code) {
  return /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(String(code || "").toUpperCase());
}

export function createRoom(owner, options = {}) {
  let code;
  do code = generateRoomCode();
  while (rooms.has(code));
  const room = new PokerRoom({ code, ownerId: owner.id, ...options });
  room.addPlayer(owner);
  rooms.set(code, room);
  return room;
}

export function getRoom(code) {
  const normalized = String(code || "").toUpperCase();
  if (!isValidRoomCode(normalized)) return null;
  return rooms.get(normalized);
}

export function joinRoom(code, user) {
  const room = getRoom(code);
  if (!room) throw Object.assign(new Error("Room not found"), { status: 404 });
  const player = room.addPlayer(user);
  return { room, player };
}
