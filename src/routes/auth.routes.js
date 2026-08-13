const express = require('express');
const rateLimit = require('express-rate-limit');
const { signup, login, refresh, logout } = require('../controllers/auth.controller');

const router = express.Router();

// Basic rate limiting on auth endpoints to slow down credential stuffing / brute force
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/signup', authLimiter, signup);
router.post('/login', authLimiter, login);
router.post('/refresh', refresh);
router.post('/logout', logout);

module.exports = router;
