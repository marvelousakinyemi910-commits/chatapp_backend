const { z } = require('zod');
const prisma = require('../lib/prisma');

const createChannelSchema = z.object({
  type: z.enum(['dm', 'group_public', 'group_private']),
  name: z.string().min(1).max(100).optional(),
  memberIds: z.array(z.string()).min(1), // other participants besides creator
});

async function listMyChannels(req, res, next) {
  try {
    const memberships = await prisma.channelMember.findMany({
      where: { userId: req.userId },
      include: {
        channel: {
          include: {
            members: { include: { user: { select: { id: true, displayName: true, avatarUrl: true, presence: true } } } },
          },
        },
      },
      orderBy: { joinedAt: 'desc' },
    });
    res.json(memberships.map((m) => m.channel));
  } catch (err) {
    next(err);
  }
}

async function createChannel(req, res, next) {
  try {
    const { type, name, memberIds } = createChannelSchema.parse(req.body);

    if (type === 'dm') {
      if (memberIds.length !== 1) {
        return res.status(400).json({ error: 'DM channels require exactly one other member' });
      }
      // Reuse existing DM channel if one already exists between these two users
      const existing = await prisma.channel.findFirst({
        where: {
          type: 'dm',
          AND: [
            { members: { some: { userId: req.userId } } },
            { members: { some: { userId: memberIds[0] } } },
          ],
        },
        include: { members: true },
      });
      if (existing && existing.members.length === 2) {
        return res.json(existing);
      }
    }

    const allMemberIds = Array.from(new Set([req.userId, ...memberIds]));

    const channel = await prisma.channel.create({
      data: {
        type,
        name: type === 'dm' ? null : name,
        createdBy: req.userId,
        members: {
          create: allMemberIds.map((userId) => ({
            userId,
            role: userId === req.userId ? 'owner' : 'member',
          })),
        },
      },
      include: {
        members: { include: { user: { select: { id: true, displayName: true, avatarUrl: true } } } },
      },
    });

    res.status(201).json(channel);
  } catch (err) {
    next(err);
  }
}

async function addMember(req, res, next) {
  try {
    const { id: channelId } = req.params;
    const { userId } = z.object({ userId: z.string() }).parse(req.body);

    const requester = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId: req.userId } },
    });
    if (!requester) return res.status(403).json({ error: 'Not a member of this channel' });

    const member = await prisma.channelMember.create({
      data: { channelId, userId, role: 'member' },
    });
    res.status(201).json(member);
  } catch (err) {
    next(err);
  }
}

async function removeMember(req, res, next) {
  try {
    const { id: channelId, userId: targetUserId } = req.params;

    const requester = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId: req.userId } },
    });
    if (!requester || (requester.role === 'member' && req.userId !== targetUserId)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    await prisma.channelMember.delete({
      where: { channelId_userId: { channelId, userId: targetUserId } },
    });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

// Paginated message history — cursor is a message id, per PRD API surface (section 8)
async function getMessages(req, res, next) {
  try {
    const { id: channelId } = req.params;
    const { cursor, limit = '30' } = req.query;

    const membership = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId: req.userId } },
    });
    if (!membership) return res.status(403).json({ error: 'Not a member of this channel' });

    const take = Math.min(parseInt(limit, 10) || 30, 100);

    const messages = await prisma.message.findMany({
      where: { channelId, deletedAt: null },
      orderBy: { seq: 'desc' },
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        sender: { select: { id: true, displayName: true, avatarUrl: true } },
        reactions: true,
      },
    });

    const nextCursor = messages.length === take ? messages[messages.length - 1].id : null;

    res.json({
      messages: messages.reverse(),
      nextCursor,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { listMyChannels, createChannel, addMember, removeMember, getMessages };
