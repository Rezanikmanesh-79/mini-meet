const params = new URLSearchParams(location.search);
const roomId = params.get('room');
const username = params.get('username');

const socket = io();
const peers = new Map();
let localStream;
let isMuted = true;

const config = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
};

function init() {
  socket.emit('join-room', { roomId, username });
}

// دکمه میوت/آنمیوت
document.getElementById('muteBtn').addEventListener('click', async () => {
  if (!localStream) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      console.log('Microphone access granted');
      
      // به همه پیرهای موجود ترک اضافه کن
      for (const [peerId, peer] of peers) {
        const senders = peer.getSenders();
        if (!senders.find(s => s.track?.kind === 'audio')) {
          localStream.getTracks().forEach(track => peer.addTrack(track, localStream));
          
          // ری‌نگوشیت کن
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          socket.emit('signal', { to: peerId, signal: { offer } });
        }
      }
      
      isMuted = false;
      const btn = document.getElementById('muteBtn');
      btn.textContent = '🔊 خاموش کردن میکروفون';
      btn.classList.add('unmuted');
    } catch (error) {
      console.error('Microphone access denied:', error);
      alert('لطفا دسترسی به میکروفون را بدهید');
    }
    return;
  }
  
  isMuted = !isMuted;
  localStream.getAudioTracks().forEach(track => track.enabled = !isMuted);
  
  const btn = document.getElementById('muteBtn');
  if (isMuted) {
    btn.textContent = '🔇 روشن کردن میکروفون';
    btn.classList.remove('unmuted');
  } else {
    btn.textContent = '🔊 خاموش کردن میکروفون';
    btn.classList.add('unmuted');
  }
});

socket.on('connect', () => {
  console.log('Connected to server');
});

socket.on('user-list', (users) => {
  console.log('User list received:', users);
  const userList = document.getElementById('userList');
  userList.innerHTML = users.map(u => `<li>${u.username}${u.id === socket.id ? ' (شما)' : ''}</li>`).join('');
});

socket.on('user-joined', async ({ id, username }) => {
  console.log('User joined:', username);
  addSystemMessage(`${username} وارد شد`);
  
  const peer = new RTCPeerConnection(config);
  peers.set(id, peer);
  
  if (localStream) {
    localStream.getTracks().forEach(track => peer.addTrack(track, localStream));
  }
  
  peer.ontrack = (event) => {
    console.log('Receiving audio from:', id);
    const audio = new Audio();
    audio.srcObject = event.streams[0];
    audio.play();
  };
  
  peer.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('signal', { to: id, signal: { candidate: event.candidate } });
    }
  };
  
  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  socket.emit('signal', { to: id, signal: { offer } });
});

socket.on('signal', async ({ from, signal }) => {
  let peer = peers.get(from);
  if (!peer) {
    peer = new RTCPeerConnection(config);
    peers.set(from, peer);
    
    if (localStream) {
      localStream.getTracks().forEach(track => peer.addTrack(track, localStream));
    }
    
    peer.ontrack = (event) => {
      console.log('Receiving audio from:', from);
      const audio = new Audio();
      audio.srcObject = event.streams[0];
      audio.play();
    };
    
    peer.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('signal', { to: from, signal: { candidate: event.candidate } });
      }
    };
  }
  
  try {
    if (signal.offer) {
      await peer.setRemoteDescription(new RTCSessionDescription(signal.offer));
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      socket.emit('signal', { to: from, signal: { answer } });
    } else if (signal.answer) {
      await peer.setRemoteDescription(new RTCSessionDescription(signal.answer));
    } else if (signal.candidate) {
      await peer.addIceCandidate(new RTCIceCandidate(signal.candidate));
    }
  } catch (error) {
    console.error('Signal error:', error);
  }
});

socket.on('user-left', ({ username }) => {
  console.log('User left:', username);
  addSystemMessage(`${username} خارج شد`);
});

socket.on('chat-message', ({ username, message }) => {
  addMessage(username, message);
});

document.getElementById('sendBtn').addEventListener('click', sendMessage);
document.getElementById('messageInput').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') sendMessage();
});

function sendMessage() {
  const input = document.getElementById('messageInput');
  const message = input.value.trim();
  if (message) {
    socket.emit('chat-message', message);
    input.value = '';
  }
}

function addMessage(username, message) {
  const messages = document.getElementById('messages');
  const div = document.createElement('div');
  div.className = 'message';
  div.innerHTML = `<div class="username">${username}</div><div>${message}</div>`;
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
}

function addSystemMessage(message) {
  const messages = document.getElementById('messages');
  const div = document.createElement('div');
  div.className = 'system-message';
  div.textContent = message;
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
}

init();
