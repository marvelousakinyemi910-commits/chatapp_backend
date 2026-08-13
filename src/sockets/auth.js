const { verifyAccessToken } = require('../utils/jwt');

// Socket.IO middleware — expects token via handshake.auth.token
function socketAuth(socket, next) {
  const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.replace('Bearer ', '');
  if (!token) return next(new Error('Authentication required'));
  try {
    const payload = verifyAccessToken(token);
    socket.userId = payload.sub;
    next();
  } catch {
    next(new Error('Invalid or expired token'));
  }
}

module.exports = { socketAuth };
