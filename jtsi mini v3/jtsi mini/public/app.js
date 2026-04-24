const socket = io()

const url = new URLSearchParams(location.search)
const roomId = url.get("room")
const username = url.get("username")

// ─── STATE ───────────────────────────────────────────────
const peers = new Map()
const pendingCandidates = new Map()

// لیست همه شرکت‌کننده‌ها به ترتیب
// هر آیتم: { id, username, stream: MediaStream|null }
const participants = []
let currentIndex = 0

// ─── DOM ─────────────────────────────────────────────────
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
const chatPanel       = document.getElementById("chatPanel")
const chatCloseBtn    = document.getElementById("chatCloseBtn")
const messages        = document.getElementById("messages")
const msgBox          = document.getElementById("msgBox")
const sendBtn         = document.getElementById("sendBtn")
const audioContainer  = document.getElementById("audioContainer")

let localStream     = new MediaStream()
let isScreenSharing = false

const config = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
}

function log(msg, data = "") {
  console.log(`[WebRTC] ${msg}`, data)
}

// ─── PARTICIPANTS ─────────────────────────────────────────

function addParticipant(id, name) {
  if (participants.find(p => p.id === id)) return
  participants.push({ id, username: name, stream: null, hasVideo: false })
  log("Participant added:", name)
  renderIndicator()
  renderCurrent()
}

function removeParticipant(id) {
  const idx = participants.findIndex(p => p.id === id)
  if (idx === -1) return
  participants.splice(idx, 1)

  // اگه index رفت بیرون، برگرد به آخری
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
  log("Stream set for:", p.username, "hasVideo:", hasVideo)

  // اگه همین نفر الان نمایش داده میشه، آپدیت کن
  if (participants[currentIndex]?.id === id) {
    renderCurrent()
  }
}

// ─── RENDER ──────────────────────────────────────────────

function renderCurrent() {
  const p = participants[currentIndex]

  if (!p) {
    // هیچ‌کس نیست
    mainVideo.srcObject = null
    mainVideo.classList.add("hidden")
    namePlaceholder.classList.remove("hidden")
    placeholderName.textContent = "؟"
    prevBtn.disabled = true
    nextBtn.disabled = true
    return
  }

  prevBtn.disabled = currentIndex === 0
  nextBtn.disabled = currentIndex === participants.length - 1

  if (p.hasVideo && p.stream) {
    // ویدیو داره
    mainVideo.srcObject = p.stream
    mainVideo.classList.remove("hidden")
    namePlaceholder.classList.add("hidden")
    mainVideo.play().catch(() => {
      mainVideo.onclick = () => mainVideo.play()
    })
  } else {
    // فقط اسم نشون بده
    mainVideo.srcObject = null
    mainVideo.classList.add("hidden")
    namePlaceholder.classList.remove("hidden")
    placeholderName.textContent = p.username || p.id.slice(0, 6)
  }

  // audio جدا handle میشه
  renderIndicator()
}

function renderIndicator() {
  peerIndicator.innerHTML = ""
  participants.forEach((_, i) => {
    const dot = document.createElement("div")
    dot.className = "dot" + (i === currentIndex ? " active" : "")
    dot.onclick = () => goTo(i)
    peerIndicator.appendChild(dot)
  })
}

function goTo(index) {
  if (index < 0 || index >= participants.length) return
  currentIndex = index
  renderCurrent()
}

// ─── NAV BUTTONS ─────────────────────────────────────────

prevBtn.onclick = () => goTo(currentIndex - 1)
nextBtn.onclick = () => goTo(currentIndex + 1)

// کیبورد
document.addEventListener("keydown", e => {
  if (e.target === msgBox) return // توی چت نباشه

  if (e.key === "ArrowLeft")  goTo(currentIndex + 1)
  if (e.key === "ArrowRight") goTo(currentIndex - 1)
})

// ─── FULLSCREEN ───────────────────────────────────────────

fullscreenBtn.onclick   = toggleFullscreen
mainVideo.ondblclick    = toggleFullscreen

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    mainVideo.requestFullscreen().catch(err => log("Fullscreen error:", err.message))
  } else {
    document.exitFullscreen()
  }
}

// ─── CHAT ─────────────────────────────────────────────────

chatToggleBtn.onclick = () => {
  chatPanel.classList.remove("closed")
  document.body.classList.add("chat-open")
}

chatCloseBtn.onclick = () => {
  chatPanel.classList.add("closed")
  document.body.classList.remove("chat-open")
}

sendBtn.onclick = sendMessage
msgBox.onkeydown = e => { if (e.key === "Enter") sendMessage() }

function sendMessage() {
  const msg = msgBox.value.trim()
  if (!msg) return
  socket.emit("chat", msg)
  msgBox.value = ""
}

socket.on("chat", ({ user, message }) => {
  const div = document.createElement("div")
  div.className = user === username ? "msg-mine" : "msg-other"
  div.innerHTML = `<div class="msg-name">${user}</div>${message}`
  messages.appendChild(div)
  messages.scrollTop = messages.scrollHeight

  // نشانگر پیام جدید اگه چت بسته بود
  if (chatPanel.classList.contains("closed")) {
    chatToggleBtn.textContent = "💬 چت 🔴"
    chatToggleBtn.classList.add("active")
  }
})

// وقتی چت باز شد نشانگر رو پاک کن
chatToggleBtn.onclick = () => {
  chatPanel.classList.remove("closed")
  document.body.classList.add("chat-open")
  chatToggleBtn.textContent = "💬 چت"
  chatToggleBtn.classList.remove("active")
  messages.scrollTop = messages.scrollHeight
}

// ─── AUDIO ───────────────────────────────────────────────

function ensureAudio(remoteId, stream) {
  let audio = document.getElementById("audio-" + remoteId)
  if (!audio) {
    audio = document.createElement("audio")
    audio.id = "audio-" + remoteId
    audio.autoplay = true
    audioContainer.appendChild(audio)
  }
  if (audio.srcObject !== stream) {
    audio.srcObject = stream
  }
  audio.play().catch(() => {
    document.addEventListener("click", () => audio.play(), { once: true })
  })
}

// ─── WEBRTC ──────────────────────────────────────────────

async function start() {
  log("Starting...")

  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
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

  socket.emit("join-room", { roomId, username })
}

function createPeer(remoteId, polite = false) {
  if (peers.has(remoteId)) return peers.get(remoteId)

  log("Creating peer:", remoteId, polite ? "(polite)" : "(impolite)")

  const pc = new RTCPeerConnection(config)
  let makingOffer = false

  localStream.getTracks().forEach(track => pc.addTrack(track, localStream))

  pc.ontrack = ({ track, streams }) => {
    log("Got remote track:", track.kind, "from:", remoteId)

    const attach = () => {
      const stream = streams[0]

      if (track.kind === "audio") {
        ensureAudio(remoteId, stream)
      }

      if (track.kind === "video") {
        setParticipantStream(remoteId, stream, true)
      }
    }

    track.onunmute = attach
    if (track.readyState === "live") attach()
  }

  pc.onicecandidate = ({ candidate }) => {
    if (candidate) socket.emit("ice-candidate", { to: remoteId, candidate })
  }

  pc.oniceconnectionstatechange = () => {
    log(`ICE [${remoteId}]:`, pc.iceConnectionState)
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

  pc._polite = polite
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

// ─── SOCKET ──────────────────────────────────────────────

socket.on("user-list", users => {
  log("user-list:", users.length)
  users.forEach(u => {
    if (u.id === socket.id) return
    addParticipant(u.id, u.username)
    createPeer(u.id, false)
  })
})

socket.on("user-joined", u => {
  log("user-joined:", u.username)
  addParticipant(u.id, u.username)
  createPeer(u.id, true)
})

socket.on("offer", async ({ from, offer }) => {
  const pc = createPeer(from, true)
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
  log("User left:", id)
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

    // نمایش به خودت - اضافه کن به participants اگه نیست
    const selfId = "self"
    let selfP = participants.find(p => p.id === selfId)
    if (!selfP) {
      addParticipant(selfId, username + " (شما)")
    }
    setParticipantStream(selfId, screenStream, true)

    // به همه peer ها بفرست
    for (const [id, pc] of peers) {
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

      for (const [id, pc] of peers) {
        const videoSender = pc.getSenders().find(s => s.track?.kind === "video")
        if (!videoSender) continue
        const camTrack = localStream.getVideoTracks()[0]
        await videoSender.replaceTrack(camTrack || null)
      }
    }

  } catch (err) {
    isScreenSharing = false
    log("Screen share error:", err.message)
  }
}

// ─── INIT ─────────────────────────────────────────────────

start()
