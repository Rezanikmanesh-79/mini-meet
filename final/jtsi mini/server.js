const express = require("express");
const https = require("https");
const { Server } = require("socket.io");
const path = require("path");
const fs = require("fs");

const app = express();

const server = https.createServer(
  {
    key: fs.readFileSync("server.key"),
    cert: fs.readFileSync("server.cert")
  },
  app
);

const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

io.on("connection", socket => {

  socket.on("join-room", ({ roomId, username }) => {

    socket.join(roomId);

    if (!rooms.has(roomId)) {
      rooms.set(roomId, new Map());
    }

    rooms.get(roomId).set(socket.id, username);

    const users = [...rooms.get(roomId)].map(([id, name]) => ({
      id,
      username: name
    }));

    socket.emit("user-list", users);

    socket.to(roomId).emit("user-joined", {
      id: socket.id,
      username
    });

    socket.on("offer", data => {
      io.to(data.to).emit("offer", { from: socket.id, offer: data.offer });
    });

    socket.on("answer", data => {
      io.to(data.to).emit("answer", { from: socket.id, answer: data.answer });
    });

    socket.on("ice-candidate", data => {
      io.to(data.to).emit("ice-candidate", {
        from: socket.id,
        candidate: data.candidate
      });
    });

    socket.on("chat", msg => {
      io.to(roomId).emit("chat", {
        user: username,
        message: msg
      });
    });

    socket.on("disconnect", () => {

      if (!rooms.has(roomId)) return;

      rooms.get(roomId).delete(socket.id);

      socket.to(roomId).emit("user-left", socket.id);

      if (rooms.get(roomId).size === 0) {
        rooms.delete(roomId);
      }

    });

  });

});

server.listen(3000, "0.0.0.0", () => {
  console.log("Server running at https://localhost:3000");
});
