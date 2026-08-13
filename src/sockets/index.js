const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { createClient } = require('redis');
const env = require('../config/env');
const prisma = require('../lib/prisma');
const { socketAuth } = require('./auth');
const { registerMessageHandlers } = require('./handlers/message.handler');
const {
  registerPresenceHandlers, setPresence, onConnect, onDisconnect,
} = require('./handlers/presence.handler');

async function initSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: env.CORS_ORIGIN, credentials: true },
  });

  // Redis pub/sub adapter enables horizontal scale-out across nodes (PRD 6.1).
  // Optional for a single-instance deploy tonight — set REDIS_URL to enable.
  if (env.REDIS_URL) {
    const pubClient = createClient({ url: env.REDIS_URL });
    const subClient = pubClient.duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    console.log('Socket.IO Redis adapter connected');
  } else {
    console.log('REDIS_URL not set — running single-node (fine for MVP tonight, add Redis before scaling out)');
  }

  io.use(socketAuth);

  io.on('connection', async (socket) => {
    const { userId } = socket;

    // Join a room per channel the user belongs to, so broadcasts reach them
    const memberships = await prisma.channelMember.findMany({
      where: { userId },
      select: { channelId: true },
    });
    memberships.forEach(({ channelId }) => socket.join(`channel:${channelId}`));
    socket.join(`user:${userId}`); // for direct-to-user events if needed later

    onConnect(userId);
    await setPresence(io, userId, 'online');

    registerMessageHandlers(io, socket);
    registerPresenceHandlers(io, socket);

    // Allow client to (re)join a channel room right after creating/joining one via REST
    socket.on('channel:join', ({ channelId }) => {
      if (channelId) socket.join(`channel:${channelId}`);
    });
    socket.on('channel:leave', ({ channelId }) => {
      if (channelId) socket.leave(`channel:${channelId}`);
    });

    socket.on('disconnect', async () => {
      const wasLast = onDisconnect(userId);
      if (wasLast) {
        await setPresence(io, userId, 'offline');
      }
    });
  });

  return io;
}

module.exports = { initSocketServer };
