import express from 'express';
import https from 'https';
import fs from 'fs';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();

const server = https.createServer({
  key: fs.readFileSync(join(__dirname, '../server.key')),
  cert: fs.readFileSync(join(__dirname, '../server.cert'))
}, app);

const io = new Server(server);

app.use(express.static(join(__dirname, '../public')));

const rooms = new Map();

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('join-room', ({ roomId, username }) => {
    socket.join(roomId);
    socket.username = username;
    socket.roomId = roomId;

    if (!rooms.has(roomId)) {
      rooms.set(roomId, new Map());
    }
    rooms.get(roomId).set(socket.id, { id: socket.id, username });

    const users = Array.from(rooms.get(roomId).values());
    io.to(roomId).emit('user-list', users);
    socket.to(roomId).emit('user-joined', { id: socket.id, username });

    console.log(`${username} joined room ${roomId}`);
  });

  socket.on('signal', ({ to, signal }) => {
    io.to(to).emit('signal', { from: socket.id, signal });
  });

  socket.on('chat-message', (message) => {
    if (socket.roomId) {
      io.to(socket.roomId).emit('chat-message', {
        username: socket.username,
        message
      });
    }
  });

  socket.on('disconnect', () => {
    if (socket.roomId && rooms.has(socket.roomId)) {
      rooms.get(socket.roomId).delete(socket.id);
      const users = Array.from(rooms.get(roomId).values());
      io.to(socket.roomId).emit('user-list', users);
      socket.to(socket.roomId).emit('user-left', { username: socket.username });
    }
    console.log('User disconnected:', socket.id);
  });
});

const PORT = 3000;
server.listen(PORT, () => {
  console.log(`HTTPS Server running on https://localhost:${PORT}`);
});
