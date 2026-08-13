const express = require('express');
const { requireAuth } = require('../middleware/auth');
const {
  listMyChannels, createChannel, addMember, removeMember, getMessages,
} = require('../controllers/channel.controller');

const router = express.Router();

router.use(requireAuth);

router.get('/', listMyChannels);
router.post('/', createChannel);
router.post('/:id/members', addMember);
router.delete('/:id/members/:userId', removeMember);
router.get('/:id/messages', getMessages);

module.exports = router;
