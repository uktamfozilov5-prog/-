import { Router } from "express";
import { verifyHttpToken } from "../middleware/auth.js";
import { createRoom, getRoom, joinRoom, isValidRoomCode } from "../gameEngine/roomStore.js";

const router = Router();
router.use(verifyHttpToken);

router.post("/", (req, res) => {
  const smallBlind = Math.min(100, Math.max(1, Number(req.body.smallBlind) || 5));
  const bigBlind = Math.min(200, Math.max(smallBlind * 2, Number(req.body.bigBlind) || 10));
  const maxPlayers = Math.min(9, Math.max(2, Number(req.body.maxPlayers) || 6));
  const startingStack = Math.min(100000, Math.max(bigBlind * 10, Number(req.body.startingStack) || 1000));
  const room = createRoom(req.user, { smallBlind, bigBlind, maxPlayers, startingStack });
  res.status(201).json({ code: room.code, room: room.publicState(req.user.id) });
});

router.post("/:code/join", (req, res) => {
  if (!isValidRoomCode(req.params.code)) return res.status(400).json({ error: "ID комнаты должен содержать 6 заглавных букв" });
  const { room } = joinRoom(req.params.code, req.user);
  res.json({ code: room.code, room: room.publicState(req.user.id) });
});

router.post("/:code/start", (req, res) => {
  const room = getRoom(req.params.code);
  if (!room) return res.status(404).json({ error: "Room not found" });
  if (room.ownerId !== req.user.id) return res.status(403).json({ error: "Only the room owner can start" });
  room.startHand();
  res.json(room.publicState(req.user.id));
});

router.post("/:code/action", (req, res) => {
  const room = getRoom(req.params.code);
  if (!room) return res.status(404).json({ error: "Room not found" });
  const state = room.action(req.user.id, String(req.body.action || ""), Number(req.body.amount) || 0);
  res.json(state);
});

router.get("/:code", (req, res) => {
  const room = getRoom(req.params.code);
  if (!room) return res.status(404).json({ error: "Room not found" });
  res.json(room.publicState(req.user.id));
});

export default router;
