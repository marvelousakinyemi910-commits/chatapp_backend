/**
 * Smoke test for the chat backend — run this against a deployed (or local) instance
 * to confirm auth, channel creation, and real-time delivery actually work end-to-end.
 *
 * Usage:
 *   npm install --no-save socket.io-client   (not a runtime dependency, only needed for this script)
 *   BASE_URL=https://your-app.onrender.com node scripts/smoke-test.js
 *
 * Requires Node 18+ (uses built-in fetch).
 */

const { io } = require('socket.io-client');

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const WS_URL = BASE_URL.replace(/^http/, 'ws').replace(/^https/, 'wss').startsWith('ws')
  ? BASE_URL
  : BASE_URL; // socket.io-client accepts http(s) URLs directly too

const rand = () => Math.random().toString(36).slice(2, 8);

function log(step, ok, extra = '') {
  const mark = ok ? '✅' : '❌';
  console.log(`${mark} ${step}${extra ? ' — ' + extra : ''}`);
  if (!ok) process.exitCode = 1;
}

async function signup(email, password, displayName) {
  const res = await fetch(`${BASE_URL}/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName }),
  });
  if (!res.ok) throw new Error(`signup failed: ${res.status} ${await res.text()}`);
  return res.json();
}

function connectSocket(accessToken) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE_URL, { auth: { token: accessToken }, transports: ['websocket'] });
    const timeout = setTimeout(() => reject(new Error('socket connect timeout')), 8000);
    socket.on('connect', () => {
      clearTimeout(timeout);
      resolve(socket);
    });
    socket.on('connect_error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

async function main() {
  console.log(`\nRunning smoke test against ${BASE_URL}\n`);

  // 1. Health check
  const health = await fetch(`${BASE_URL}/health`).then((r) => r.json()).catch(() => null);
  log('Health check', !!health && health.status === 'ok');

  // 2. Sign up two users
  const suffix = rand();
  const alice = await signup(`alice-${suffix}@test.dev`, 'password123', 'Alice');
  log('Signup Alice', !!alice.accessToken);
  const bob = await signup(`bob-${suffix}@test.dev`, 'password123', 'Bob');
  log('Signup Bob', !!bob.accessToken);

  // 3. Alice creates a DM channel with Bob
  const channelRes = await fetch(`${BASE_URL}/channels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${alice.accessToken}` },
    body: JSON.stringify({ type: 'dm', memberIds: [bob.user.id] }),
  });
  const channel = await channelRes.json();
  log('Create DM channel', channelRes.ok && !!channel.id, channel.id);

  // 4. Both connect via WebSocket
  const aliceSocket = await connectSocket(alice.accessToken);
  log('Alice socket connected', aliceSocket.connected);
  const bobSocket = await connectSocket(bob.accessToken);
  log('Bob socket connected', bobSocket.connected);

  // Give sockets a moment to join their channel rooms after connect
  await new Promise((r) => setTimeout(r, 500));

  // 5. Bob listens, Alice sends — confirm real-time delivery
  const received = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('message:new not received within 5s')), 5000);
    bobSocket.once('message:new', (msg) => {
      clearTimeout(timeout);
      resolve(msg);
    });
  });

  const sendAck = await new Promise((resolve) => {
    aliceSocket.emit('message:send', { channelId: channel.id, content: 'hello from smoke test' }, resolve);
  });
  log('message:send acked', !sendAck?.error, sendAck?.error || '');

  const msg = await received.catch((e) => {
    log('Bob received message:new', false, e.message);
    return null;
  });
  if (msg) {
    log('Bob received message:new', msg.content === 'hello from smoke test');
  }

  // 6. Message history via REST reflects it
  const historyRes = await fetch(`${BASE_URL}/channels/${channel.id}/messages`, {
    headers: { Authorization: `Bearer ${bob.accessToken}` },
  });
  const history = await historyRes.json();
  log('Message appears in history', history.messages?.some((m) => m.content === 'hello from smoke test'));

  aliceSocket.close();
  bobSocket.close();

  console.log('\nDone.\n');
}

main().catch((err) => {
  console.error('Smoke test crashed:', err);
  process.exit(1);
});
