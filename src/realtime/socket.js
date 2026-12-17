import { verifySocketToken } from "../middleware/auth.js";
import { getRoom, joinRoom } from "../gameEngine/roomStore.js";

export function initSocket(io) {
  io.use((socket, next) => {
    try {
      socket.user = verifySocketToken(socket.handshake.auth?.token);
      next();
    } catch {
      next(new Error("Authentication required"));
    }
  });

  io.on("connection", socket => {
    socket.on("room:join", ({ code } = {}, acknowledge = () => {}) => {
      try {
        if (typeof code !== "string" || !/^[ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(code.toUpperCase())) throw new Error("Invalid room code");
        const { room } = joinRoom(code, socket.user);
        socket.join(room.code);
        acknowledge({ ok: true, room: room.publicState(socket.user.id) });
      } catch (error) {
        acknowledge({ ok: false, error: error.message });
      }
    });

    socket.on("room:start", ({ code } = {}, acknowledge = () => {}) => {
      try {
        const room = getRoom(code);
        if (!room) throw new Error("Room not found");
        if (room.ownerId !== socket.user.id) throw new Error("Only the room owner can start");
        room.startHand();
        io.to(room.code).emit("room:state", room.publicState());
        acknowledge({ ok: true });
      } catch (error) {
        acknowledge({ ok: false, error: error.message });
      }
    });

    socket.on("game:action", ({ code, action, amount } = {}, acknowledge = () => {}) => {
      try {
        const room = getRoom(code);
        if (!room) throw new Error("Room not found");
        room.action(socket.user.id, action, amount);
        io.to(room.code).emit("room:state", room.publicState());
        acknowledge({ ok: true });
      } catch (error) {
        acknowledge({ ok: false, error: error.message });
      }
    });

    socket.on("disconnect", () => {
      for (const roomCode of socket.rooms) {
        if (roomCode === socket.id) continue;
        const room = getRoom(roomCode);
        if (room?.leavePlayer(socket.user.id)) {
          io.to(room.code).emit("room:state", room.publicState());
        }
      }
    });
  });
}
