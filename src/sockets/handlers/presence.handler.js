const prisma = require('../../lib/prisma');

// Tracks how many active sockets each user has, so presence only flips to
// offline once ALL of a user's devices/tabs have disconnected (multi-device support).
const activeConnections = new Map(); // userId -> count

function registerPresenceHandlers(io, socket) {
  socket.on('typing:start', ({ channelId }) => {
    if (!channelId) return;
    socket.to(`channel:${channelId}`).emit('typing:start', { channelId, userId: socket.userId });
  });

  socket.on('typing:stop', ({ channelId }) => {
    if (!channelId) return;
    socket.to(`channel:${channelId}`).emit('typing:stop', { channelId, userId: socket.userId });
  });

  socket.on('presence:update', async ({ status }) => {
    if (!['online', 'idle', 'offline'].includes(status)) return;
    await setPresence(io, socket.userId, status);
  });
}

async function setPresence(io, userId, presence) {
  await prisma.user.update({ where: { id: userId }, data: { presence } }).catch(() => {});
  // Broadcast to channels the user belongs to
  const memberships = await prisma.channelMember.findMany({ where: { userId }, select: { channelId: true } });
  memberships.forEach(({ channelId }) => {
    io.to(`channel:${channelId}`).emit('presence:update', { userId, presence });
  });
}

function onConnect(userId) {
  activeConnections.set(userId, (activeConnections.get(userId) || 0) + 1);
}

// Returns true if this was the user's last active connection
function onDisconnect(userId) {
  const count = (activeConnections.get(userId) || 1) - 1;
  if (count <= 0) {
    activeConnections.delete(userId);
    return true;
  }
  activeConnections.set(userId, count);
  return false;
}

module.exports = { registerPresenceHandlers, setPresence, onConnect, onDisconnect };
