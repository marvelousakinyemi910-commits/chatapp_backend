const { z } = require('zod');
const prisma = require('../lib/prisma');

const updateSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  avatarUrl: z.string().url().optional(),
  status: z.string().max(200).optional(),
});

async function getMe(req, res, next) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: {
        id: true, email: true, displayName: true, avatarUrl: true,
        status: true, presence: true, createdAt: true,
      },
    });
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
  } catch (err) {
    next(err);
  }
}

async function updateMe(req, res, next) {
  try {
    const data = updateSchema.parse(req.body);
    const user = await prisma.user.update({
      where: { id: req.userId },
      data,
      select: {
        id: true, email: true, displayName: true, avatarUrl: true,
        status: true, presence: true,
      },
    });
    res.json(user);
  } catch (err) {
    next(err);
  }
}

module.exports = { getMe, updateMe };
