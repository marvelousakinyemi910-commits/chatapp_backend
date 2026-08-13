const prisma = require('../../lib/prisma');

// Serialize BigInt seq safely for socket payloads
function serializeMessage(msg) {
  return { ...msg, seq: msg.seq?.toString?.() ?? msg.seq };
}

function registerMessageHandlers(io, socket) {
  // Client emits message:send -> server validates, persists, broadcasts message:new
  socket.on('message:send', async (payload, ack) => {
    try {
      const { channelId, content, threadParentId } = payload || {};
      if (!channelId || !content || !content.trim()) {
        return ack?.({ error: 'channelId and content are required' });
      }

      const membership = await prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId: socket.userId } },
      });
      if (!membership) return ack?.({ error: 'Not a member of this channel' });

      const message = await prisma.message.create({
        data: {
          channelId,
          senderId: socket.userId,
          content: content.trim(),
          threadParentId: threadParentId || null,
        },
        include: {
          sender: { select: { id: true, displayName: true, avatarUrl: true } },
        },
      });

      const out = serializeMessage(message);

      // Broadcast to everyone in the channel room, including sender (for multi-device sync)
      io.to(`channel:${channelId}`).emit('message:new', out);
      ack?.({ message: out });
    } catch (err) {
      console.error('message:send error', err);
      ack?.({ error: 'Failed to send message' });
    }
  });

  socket.on('message:edit', async (payload, ack) => {
    try {
      const { messageId, content } = payload || {};
      if (!messageId || !content?.trim()) return ack?.({ error: 'messageId and content required' });

      const existing = await prisma.message.findUnique({ where: { id: messageId } });
      if (!existing || existing.deletedAt) return ack?.({ error: 'Message not found' });
      if (existing.senderId !== socket.userId) return ack?.({ error: 'Cannot edit others\' messages' });

      const updated = await prisma.message.update({
        where: { id: messageId },
        data: { content: content.trim(), editedAt: new Date() },
      });

      io.to(`channel:${updated.channelId}`).emit('message:edit', serializeMessage(updated));
      ack?.({ message: serializeMessage(updated) });
    } catch (err) {
      console.error('message:edit error', err);
      ack?.({ error: 'Failed to edit message' });
    }
  });

  socket.on('message:delete', async (payload, ack) => {
    try {
      const { messageId } = payload || {};
      const existing = await prisma.message.findUnique({ where: { id: messageId } });
      if (!existing || existing.deletedAt) return ack?.({ error: 'Message not found' });
      if (existing.senderId !== socket.userId) return ack?.({ error: 'Cannot delete others\' messages' });

      await prisma.message.update({ where: { id: messageId }, data: { deletedAt: new Date() } });

      io.to(`channel:${existing.channelId}`).emit('message:delete', { messageId, channelId: existing.channelId });
      ack?.({ ok: true });
    } catch (err) {
      console.error('message:delete error', err);
      ack?.({ error: 'Failed to delete message' });
    }
  });

  // Delivery / read receipts — lightweight events per PRD data flow (6.2)
  socket.on('receipt:delivered', async ({ messageId }) => {
    try {
      await prisma.messageReceipt.upsert({
        where: { messageId_userId_status: { messageId, userId: socket.userId, status: 'delivered' } },
        create: { messageId, userId: socket.userId, status: 'delivered' },
        update: { timestamp: new Date() },
      });
      const msg = await prisma.message.findUnique({ where: { id: messageId }, select: { channelId: true } });
      if (msg) {
        io.to(`channel:${msg.channelId}`).emit('receipt:delivered', { messageId, userId: socket.userId });
      }
    } catch (err) {
      console.error('receipt:delivered error', err);
    }
  });

  socket.on('receipt:read', async ({ messageId }) => {
    try {
      await prisma.messageReceipt.upsert({
        where: { messageId_userId_status: { messageId, userId: socket.userId, status: 'read' } },
        create: { messageId, userId: socket.userId, status: 'read' },
        update: { timestamp: new Date() },
      });
      const msg = await prisma.message.findUnique({ where: { id: messageId }, select: { channelId: true } });
      if (msg) {
        io.to(`channel:${msg.channelId}`).emit('receipt:read', { messageId, userId: socket.userId });
      }
    } catch (err) {
      console.error('receipt:read error', err);
    }
  });
}

module.exports = { registerMessageHandlers };
