import { Router } from "express";
import { verifyHttpToken } from "../middleware/auth.js";
import { createRoom, getRoom, joinRoom, isValidRoomCode, rebuy } from "../gameEngine/roomStore.js";
import { getWallet } from "../gameEngine/walletStore.js";
import { broadcastRoom } from "../realtime/hub.js";

const router = Router();
router.use(verifyHttpToken);

const clamp = (value, min, max, fallback) => Math.min(max, Math.max(min, Number(value) || fallback));

function loadRoom(req) {
  if (!isValidRoomCode(req.params.code)) throw Object.assign(new Error("ID комнаты — 6 латинских букв"), { status: 400 });
  const room = getRoom(req.params.code);
  if (!room) throw Object.assign(new Error("Комната не найдена"), { status: 404 });
  return room;
}

function respond(req, res, room, status = 200) {
  broadcastRoom(room).catch(() => {});
  res.status(status).json({ code: room.code, room: room.publicState(req.user.id), wallet: getWallet(req.user.id) });
}

router.post("/", (req, res) => {
  const smallBlind = clamp(req.body.smallBlind, 1, 500, 10);
  const bigBlind = clamp(req.body.bigBlind, smallBlind * 2, 1000, smallBlind * 2);
  const maxPlayers = clamp(req.body.maxPlayers, 2, 9, 6);
  const startingStack = clamp(req.body.startingStack, bigBlind * 20, 100000, 1000);
  const room = createRoom(req.user, { smallBlind, bigBlind, maxPlayers, startingStack });
  respond(req, res, room, 201);
});

router.get("/:code", (req, res) => {
  const room = loadRoom(req);
  room.touch(req.user.id);
  res.json(room.publicState(req.user.id));
});

router.post("/:code/join", (req, res) => {
  const { room } = joinRoom(loadRoom(req).code, req.user);
  respond(req, res, room);
});

router.post("/:code/start", (req, res) => {
  const room = loadRoom(req);
  if (room.ownerId !== req.user.id) throw Object.assign(new Error("Начать игру может только создатель стола"), { status: 403 });
  room.startHand();
  respond(req, res, room);
});

router.post("/:code/action", (req, res) => {
  const room = loadRoom(req);
  room.action(req.user.id, String(req.body.action || ""), Number(req.body.amount) || 0);
  respond(req, res, room);
});

router.post("/:code/rebuy", (req, res) => {
  const room = loadRoom(req);
  rebuy(room, req.user.id);
  respond(req, res, room);
});

router.post("/:code/leave", (req, res) => {
  const room = loadRoom(req);
  room.leavePlayer(req.user.id);
  broadcastRoom(room).catch(() => {});
  res.json({ ok: true, wallet: getWallet(req.user.id) });
});

export default router;
