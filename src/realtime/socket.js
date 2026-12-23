import { verifySocketToken } from "../middleware/auth.js";
import { allRooms, getRoom, isValidRoomCode, joinRoom, rebuy } from "../gameEngine/roomStore.js";
import { getWallet } from "../gameEngine/walletStore.js";
import { broadcastRoom, setIo } from "./hub.js";

// A refresh or brief network drop should not cost a player their seat.
const RECONNECT_GRACE_MS = 20_000;

export function initSocket(io) {
  setIo(io);

  io.use((socket, next) => {
    try {
      socket.data.user = verifySocketToken(socket.handshake.auth?.token);
      next();
    } catch {
      next(new Error("Authentication required"));
    }
  });

  io.on("connection", socket => {
    const user = socket.data.user;
    const reply = (acknowledge, fn) => {
      try {
        const room = fn();
        if (room) broadcastRoom(room).catch(() => {});
        acknowledge({ ok: true, wallet: getWallet(user.id) });
      } catch (error) {
        acknowledge({ ok: false, error: error.message });
      }
    };
    const roomFor = code => {
      const room = getRoom(code);
      if (!room) throw new Error("Комната не найдена");
      return room;
    };

    socket.on("room:join", ({ code } = {}, ack = () => {}) => reply(ack, () => {
      if (typeof code !== "string" || !isValidRoomCode(code)) throw new Error("Неверный код комнаты");
      const { room } = joinRoom(code, user);
      socket.join(room.code);
      return room;
    }));

    socket.on("room:start", ({ code } = {}, ack = () => {}) => reply(ack, () => {
      const room = roomFor(code);
      if (room.ownerId !== user.id) throw new Error("Начать игру может только создатель стола");
      room.startHand();
      return room;
    }));

    socket.on("game:action", ({ code, action, amount } = {}, ack = () => {}) => reply(ack, () => {
      const room = roomFor(code);
      room.action(user.id, String(action || ""), Number(amount) || 0);
      return room;
    }));

    socket.on("room:rebuy", ({ code } = {}, ack = () => {}) => reply(ack, () => {
      const room = roomFor(code);
      rebuy(room, user.id);
      return room;
    }));

    socket.on("room:leave", ({ code } = {}, ack = () => {}) => reply(ack, () => {
      const room = roomFor(code);
      socket.leave(room.code);
      room.leavePlayer(user.id);
      return room;
    }));

    socket.on("disconnecting", () => {
      for (const code of socket.rooms) {
        if (code === socket.id) continue;
        setTimeout(async () => {
          const room = getRoom(code);
          if (!room) return;
          // Still connected from another tab or reconnected? Keep the seat.
          const sockets = await io.in(code).fetchSockets();
          if (sockets.some(other => other.data.user?.id === user.id)) return;
          if (room.leavePlayer(user.id)) broadcastRoom(room).catch(() => {});
        }, RECONNECT_GRACE_MS);
      }
    });
  });

  // Enforce turn timers in real time.
  setInterval(() => {
    for (const room of allRooms()) {
      if (!room.inHand && room.phase !== "showdown") continue;
      const before = `${room.turnIndex}:${room.phase}:${room.handNumber}`;
      try { room.applyTimeouts(); } catch { /* ignore */ }
      if (`${room.turnIndex}:${room.phase}:${room.handNumber}` !== before) broadcastRoom(room).catch(() => {});
    }
  }, 1000).unref();
}
