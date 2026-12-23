// Pushes each player their own view of the table (so hole cards stay private).
let io = null;

export function setIo(instance) {
  io = instance;
}

export async function broadcastRoom(room) {
  if (!io) return;
  const sockets = await io.in(room.code).fetchSockets();
  for (const socket of sockets) socket.emit("room:state", room.publicState(socket.data.user?.id));
}
