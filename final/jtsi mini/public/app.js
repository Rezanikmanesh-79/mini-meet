const socket = io()

// ─── STATE ───────────────────────────────────────────────
let roomId    = null
let username  = null

const peers             = new Map()
const pendingCandidates = new Map()
const participants      = []
let   currentIndex      = 0
let   localStream       = new MediaStream()
let   isScreenSharing   = false

const config = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
}

function log(msg, data = "") {
  console.log(`[WebRTC] ${msg}`, data)
}

// ─── DOM ─────────────────────────────────────────────────

// lobby
const lobby         = document.getElementById("lobby")
const usernameInput = document.getElementById("usernameInput")
const roomInput     = document.getElementById("roomInput")
const randomRoomBtn = document.getElementById("randomRoomBtn")
const joinBtn       = document.getElementById("joinBtn")
const lobbyError    = document.getElementById("lobbyError")

// room
const roomEl          = document.getElementById("room")
const roomNameEl      = document.getElementById("roomName")
const selfNameEl      = document.getElementById("selfName")
const mainVideo       = document.getElementById("mainVideo")
const namePlaceholder = document.getElementById("namePlaceholder")
const placeholderName = document.getElementById("placeholderName")
const prevBtn         = document.getElementById("prevBtn")
const nextBtn         = document.getElementById("nextBtn")
const peerIndicator   = document.getElementById("peerIndicator")
const fullscreenBtn   = document.getElementById("fullscreenBtn")
const muteBtn         = document.getElementById("muteBtn")
const screenBtn       = document.getElementById("screenBtn")
const chatToggleBtn   = document.getElementById("chatToggleBtn")
const leaveBtn        = document.getElementById("leaveBtn")
const chatPanel       = document.getElementById("chatPanel")
const chatCloseBtn    = document.getElementById("chatCloseBtn")
const messages        = document.getElementById("messages")
const msgBox          = document.getElementById("msgBox")
const sendBtn         = document.getElementById("sendBtn")
const audioContainer  = document.getElementById("audioContainer")

// ═══════════════════════════════════════════════════════
// LOBBY
// ═══════════════════════════════════════════════════════

// اتاق تصادفی
randomRoomBtn.onclick = () => {
  const words = ["sky","fire","ocean","stone","wolf","moon","star","blade","river","cloud"]
  const pick  = () => words[Math.floor(Math.random() * words.length)]
  roomInput.value = pick() + "-" + pick()
  roomInput.focus()
}

// Enter روی هر input
usernameInput.onkeydown = e => { if (e.key === "Enter") roomInput.focus() }
roomInput.onkeydown     = e => { if (e.key === "Enter") handleJoin() }
joinBtn.onclick         = handleJoin

function handleJoin() {
  const name = usernameInput.value.trim()
  const room = roomInput.value.trim()

  // validation
  if (!name) {
    showLobbyError("لطفاً نام خود را وارد کنید")
    usernameInput.focus()
    return
  }
  if (!room) {
    showLobbyError("لطفاً نام اتاق را وارد کنید")
    roomInput.focus()
    return
  }
  if (room.length < 3) {
    showLobbyError("نام اتاق باید حداقل ۳ کاراکتر باشد")
    roomInput.focus()
    return
  }

  lobbyError.textContent = ""
  joinBtn.disabled = true
  joinBtn.textContent = "در حال اتصال..."

  username = name
  roomId   = room

  enterRoom()
}

function showLobbyError(msg) {
  lobbyError.textContent = msg
  // بعد از ۳ ثانیه پاک شه
  setTimeout(() => { lobbyError.textContent = "" }, 3000)
}

// ─── ENTER ROOM ──────────────────────────────────────────

async function enterRoom() {
  // میکروفون
  try {
    const devices  = await navigator.mediaDevices.enumerateDevices()
    const hasAudio = devices.some(d => d.kind === "audioinput")

    if (hasAudio) {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false
      })
      log("Mic ready")
    } else {
      localStream = new MediaStream()
    }
  } catch (err) {
    log("getUserMedia failed:", err.message)
    localStream = new MediaStream()
  }

  // نمایش room، مخفی کردن lobby
  lobby.classList.add("hidden")
  roomEl.classList.remove("hidden")

  // اطلاعات بالا
  roomNameEl.textContent = roomId
  selfNameEl.textContent = username

  // reset دکمه‌ها
  joinBtn.disabled    = false
  joinBtn.textContent = "ورود به اتاق ←"

  socket.emit("join-room", { roomId, username })
}

// ─── LEAVE ───────────────────────────────────────────────

leaveBtn.onclick = () => {
  // بستن همه peer ها
  for (const [, pc] of peers) pc.close()
  peers.clear()
  pendingCandidates.clear()
  participants.length = 0
  currentIndex = 0

  // پاک کردن audio ها
  audioContainer.innerHTML = ""

  // socket disconnect و reconnect
  socket.disconnect()
  socket.connect()

  // برگشت به lobby
  roomEl.classList.add("hidden")
  lobby.classList.remove("hidden")

  // reset چت
  messages.innerHTML = ""
  chatPanel.classList.add("closed")
  document.body.classList.remove("chat-open")

  // reset local stream
  localStream.getTracks().forEach(t => t.stop())
  localStream = new MediaStream()

  // reset inputs
  roomInput.value = ""
  usernameInput.focus()
}

// ═══════════════════════════════════════════════════════
// PARTICIPANTS & RENDER
// ═══════════════════════════════════════════════════════

function addParticipant(id, name) {
  if (participants.find(p => p.id === id)) return
  participants.push({ id, username: name, stream: null, hasVideo: false })
  renderIndicator()
  renderCurrent()
}

function removeParticipant(id) {
  const idx = participants.findIndex(p => p.id === id)
  if (idx === -1) return
  participants.splice(idx, 1)
  if (currentIndex >= participants.length) {
    currentIndex = Math.max(0, participants.length - 1)
  }
  renderIndicator()
  renderCurrent()
}

function setParticipantStream(id, stream, hasVideo) {
  const p = participants.find(p => p.id === id)
  if (!p) return
  p.stream   = stream
  p.hasVideo = hasVideo
  if (participants[currentIndex]?.id === id) renderCurrent()
}

function renderCurrent() {
  const p = participants[currentIndex]

  prevBtn.disabled = currentIndex === 0
  nextBtn.disabled = currentIndex === participants.length - 1

  if (!p) {
    mainVideo.srcObject = null
    mainVideo.classList.add("hidden")
    namePlaceholder.classList.remove("hidden")
    placeholderName.textContent = "منتظر شرکت‌کنندگان..."
    return
  }

  if (p.hasVideo && p.stream) {
    mainVideo.srcObject = p.stream
    mainVideo.classList.remove("hidden")
    namePlaceholder.classList.add("hidden")
    mainVideo.play().catch(() => {
      mainVideo.onclick = () => mainVideo.play()
    })
  } else {
    mainVideo.srcObject = null
    mainVideo.classList.add("hidden")
    namePlaceholder.classList.remove("hidden")
    placeholderName.textContent = p.username || p.id.slice(0, 6)
  }

  renderIndicator()
}

function renderIndicator() {
  peerIndicator.innerHTML = ""
  participants.forEach((p, i) => {
    const dot = document.createElement("div")
    dot.className = "dot" + (i === currentIndex ? " active" : "")
    dot.title     = p.username
    dot.onclick   = () => goTo(i)
    peerIndicator.appendChild(dot)
  })
}

function goTo(index) {
  if (index < 0 || index >= participants.length) return
  currentIndex = index
  renderCurrent()
}

// ─── NAV ─────────────────────────────────────────────────

prevBtn.onclick = () => goTo(currentIndex - 1)
nextBtn.onclick = () => goTo(currentIndex + 1)

document.addEventListener("keydown", e => {
  if (e.target === msgBox) return
  if (e.key === "ArrowLeft")  goTo(currentIndex + 1)
  if (e.key === "ArrowRight") goTo(currentIndex - 1)
})

// ─── FULLSCREEN ───────────────────────────────────────────

fullscreenBtn.onclick = toggleFullscreen
mainVideo.ondblclick  = toggleFullscreen

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    mainVideo.requestFullscreen().catch(err => log("Fullscreen:", err.message))
  } else {
    document.exitFullscreen()
  }
}

// ─── CHAT ─────────────────────────────────────────────────

chatToggleBtn.onclick = () => {
  chatPanel.classList.remove("closed")
  document.body.classList.add("chat-open")
  chatToggleBtn.textContent = "💬 چت"
  chatToggleBtn.classList.remove("active")
  messages.scrollTop = messages.scrollHeight
}

chatCloseBtn.onclick = () => {
  chatPanel.classList.add("closed")
  document.body.classList.remove("chat-open")
}

sendBtn.onclick         = sendMessage
msgBox.onkeydown        = e => { if (e.key === "Enter") sendMessage() }

function sendMessage() {
  const msg = msgBox.value.trim()
  if (!msg) return
  socket.emit("chat", msg)
  msgBox.value = ""
}

socket.on("chat", ({ user, message }) => {
  const div  = document.createElement("div")
  div.className = user === username ? "msg-mine" : "msg-other"
  div.innerHTML = `<div class="msg-name">${user}</div>${message}`
  messages.appendChild(div)
  messages.scrollTop = messages.scrollHeight

  if (chatPanel.classList.contains("closed")) {
    chatToggleBtn.textContent = "💬 چت 🔴"
    chatToggleBtn.classList.add("active")
  }
})

// ─── AUDIO ───────────────────────────────────────────────

function ensureAudio(remoteId, stream) {
  let audio = document.getElementById("audio-" + remoteId)
  if (!audio) {
    audio = document.createElement("audio")
    audio.id       = "audio-" + remoteId
    audio.autoplay = true
    audioContainer.appendChild(audio)
  }
  if (audio.srcObject !== stream) audio.srcObject = stream
  audio.play().catch(() => {
    document.addEventListener("click", () => audio.play(), { once: true })
  })
}

// ═══════════════════════════════════════════════════════
// WEBRTC
// ═══════════════════════════════════════════════════════

function createPeer(remoteId, polite = false) {
  if (peers.has(remoteId)) return peers.get(remoteId)

  const pc          = new RTCPeerConnection(config)
  let makingOffer   = false

  localStream.getTracks().forEach(t => pc.addTrack(t, localStream))

  pc.ontrack = ({ track, streams }) => {
    const attach = () => {
      const stream = streams[0]
      if (track.kind === "audio") ensureAudio(remoteId, stream)
      if (track.kind === "video") setParticipantStream(remoteId, stream, true)
    }
    track.onunmute = attach
    if (track.readyState === "live") attach()
  }

  pc.onicecandidate = ({ candidate }) => {
    if (candidate) socket.emit("ice-candidate", { to: remoteId, candidate })
  }

  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === "failed") pc.restartIce()
  }

  pc.onnegotiationneeded = async () => {
    try {
      makingOffer = true
      await pc.setLocalDescription()
      socket.emit("offer", { to: remoteId, offer: pc.localDescription })
    } catch (err) {
      log("Negotiation error:", err.message)
    } finally {
      makingOffer = false
    }
  }

  pc._polite      = polite
  pc._makingOffer = () => makingOffer
  peers.set(remoteId, pc)

  if (pendingCandidates.has(remoteId)) {
    pendingCandidates.get(remoteId).forEach(c =>
      pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {})
    )
    pendingCandidates.delete(remoteId)
  }

  return pc
}

// ─── SOCKET EVENTS ───────────────────────────────────────

socket.on("user-list", users => {
  users.forEach(u => {
    if (u.id === socket.id) return
    addParticipant(u.id, u.username)
    createPeer(u.id, false)
  })
})

socket.on("user-joined", u => {
  addParticipant(u.id, u.username)
  createPeer(u.id, true)
})

socket.on("offer", async ({ from, offer }) => {
  const pc        = createPeer(from, true)
  const collision = pc._makingOffer() || pc.signalingState !== "stable"
  if (!pc._polite && collision) return

  try {
    await pc.setRemoteDescription(new RTCSessionDescription(offer))
    await pc.setLocalDescription()
    socket.emit("answer", { to: from, answer: pc.localDescription })
  } catch (err) {
    log("Offer error:", err.message)
  }
})

socket.on("answer", async ({ from, answer }) => {
  const pc = peers.get(from)
  if (!pc) return
  try {
    await pc.setRemoteDescription(new RTCSessionDescription(answer))
  } catch (err) {
    log("Answer error:", err.message)
  }
})

socket.on("ice-candidate", async ({ from, candidate }) => {
  const pc = peers.get(from)
  if (!pc || !pc.remoteDescription) {
    if (!pendingCandidates.has(from)) pendingCandidates.set(from, [])
    pendingCandidates.get(from).push(candidate)
    return
  }
  try {
    await pc.addIceCandidate(new RTCIceCandidate(candidate))
  } catch (err) {
    log("ICE error:", err.message)
  }
})

socket.on("user-left", id => {
  const pc = peers.get(id)
  if (pc) pc.close()
  peers.delete(id)
  pendingCandidates.delete(id)
  const audio = document.getElementById("audio-" + id)
  if (audio) audio.remove()
  removeParticipant(id)
})

// ─── MUTE ─────────────────────────────────────────────────

muteBtn.onclick = () => {
  const track = localStream.getAudioTracks()[0]
  if (!track) return
  track.enabled = !track.enabled
  muteBtn.textContent = track.enabled ? "🎙️ میکروفون" : "🔇 بی‌صدا"
  muteBtn.classList.toggle("active", !track.enabled)
}

// ─── SCREEN SHARE ─────────────────────────────────────────

screenBtn.onclick = async () => {
  if (isScreenSharing) return

  try {
    const screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { cursor: "always" },
      audio: true
    })

    isScreenSharing = true
    screenBtn.textContent = "⏹️ توقف اشتراک"
    screenBtn.classList.add("active")

    const videoTrack = screenStream.getVideoTracks()[0]
    const selfId     = "self-screen"

    addParticipant(selfId, username + " (شما)")
    setParticipantStream(selfId, screenStream, true)

    for (const [, pc] of peers) {
      const videoSender = pc.getSenders().find(s => s.track?.kind === "video")
      if (videoSender) {
        await videoSender.replaceTrack(videoTrack)
      } else {
        pc.addTrack(videoTrack, screenStream)
      }
    }

    videoTrack.onended = async () => {
      isScreenSharing = false
      screenBtn.textContent = "🖥️ اشتراک صفحه"
      screenBtn.classList.remove("active")
      removeParticipant(selfId)

      for (const [, pc] of peers) {
        const videoSender = pc.getSenders().find(s => s.track?.kind === "video")
        if (!videoSender) continue
        await videoSender.replaceTrack(localStream.getVideoTracks()[0] || null)
      }
    }

  } catch (err) {
    isScreenSharing = false
    log("Screen share error:", err.message)
  }
}
