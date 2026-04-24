const socket = io()

const url = new URLSearchParams(location.search)
const roomId = url.get("room")
const username = url.get("username")

const peers = new Map()
const pendingCandidates = new Map() // ICE candidate هایی که زود میان
const grid = document.getElementById("videoGrid")
const localVideo = document.getElementById("localVideo")

let localStream = new MediaStream()
let isScreenSharing = false

const config = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
}

// ─── HELPER: نمایش وضعیت ─────────────────────────────────
function log(msg, data = "") {
  console.log(`[WebRTC] ${msg}`, data)
}

// ─── START ───────────────────────────────────────────────
async function start() {
  log("Starting...")

  // اول همه دستگاه ها رو چک کن
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    const hasAudio = devices.some(d => d.kind === "audioinput")
    const hasVideo = devices.some(d => d.kind === "videoinput")
    log("Devices found:", { hasAudio, hasVideo })

    if (hasAudio) {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true
        },
        video: false
      })
      log("Mic ready, tracks:", localStream.getTracks().map(t => t.kind))
    } else {
      log("No audio device found")
      localStream = new MediaStream()
    }

  } catch (err) {
    log("getUserMedia failed:", err.message)
    localStream = new MediaStream()
  }

  // localVideo فقط برای نمایش خودت
  // اگه فقط audio داری نیازی به نمایش نیست
  if (localStream.getVideoTracks().length > 0) {
    localVideo.srcObject = localStream
  }

  log("Joining room:", roomId)
  socket.emit("join-room", { roomId, username })
}

// ─── CREATE PEER ─────────────────────────────────────────
function createPeer(remoteId, polite = false) {
  if (peers.has(remoteId)) {
    log("Peer already exists:", remoteId)
    return peers.get(remoteId)
  }

  log("Creating peer for:", remoteId, polite ? "(polite)" : "(impolite)")

  const pc = new RTCPeerConnection(config)
  let makingOffer = false

  // track های local رو اضافه کن
  localStream.getTracks().forEach(track => {
    log("Adding local track to peer:", track.kind)
    pc.addTrack(track, localStream)
  })

  // remote track دریافت
  pc.ontrack = ({ track, streams }) => {
    log("Got remote track:", track.kind, "from:", remoteId)

    track.onunmute = () => {
      log("Track unmuted:", track.kind)
      attachTrackToElement(remoteId, track, streams[0])
    }

    // بعضی مرورگرها unmute fire نمیکنن
    if (track.readyState === "live") {
      attachTrackToElement(remoteId, track, streams[0])
    }
  }

  // ICE candidate
  pc.onicecandidate = ({ candidate }) => {
    if (candidate) {
      socket.emit("ice-candidate", { to: remoteId, candidate })
    }
  }

  pc.oniceconnectionstatechange = () => {
    log(`ICE state with ${remoteId}:`, pc.iceConnectionState)

    if (pc.iceConnectionState === "failed") {
      log("ICE failed, restarting...")
      pc.restartIce()
    }
  }

  pc.onconnectionstatechange = () => {
    log(`Connection state with ${remoteId}:`, pc.connectionState)
  }

  pc.onsignalingstatechange = () => {
    log(`Signaling state with ${remoteId}:`, pc.signalingState)
  }

  // renegotiation - perfect negotiation pattern
  pc.onnegotiationneeded = async () => {
    try {
      makingOffer = true
      log("Negotiation needed with:", remoteId)
      await pc.setLocalDescription()
      socket.emit("offer", { to: remoteId, offer: pc.localDescription })
    } catch (err) {
      log("Negotiation error:", err.message)
    } finally {
      makingOffer = false
    }
  }

  // ذخیره اطلاعات polite رو روی pc
  pc._polite = polite
  pc._makingOffer = () => makingOffer

  peers.set(remoteId, pc)

  // pending candidate ها رو اضافه کن
  if (pendingCandidates.has(remoteId)) {
    pendingCandidates.get(remoteId).forEach(c => {
      pc.addIceCandidate(new RTCIceCandidate(c)).catch(e =>
        log("Pending ICE error:", e.message)
      )
    })
    pendingCandidates.delete(remoteId)
  }

  return pc
}

// ─── ATTACH TRACK TO ELEMENT ─────────────────────────────
// ─── ATTACH TRACK TO ELEMENT ─────────────────────────────
function attachTrackToElement(remoteId, track, stream) {
  log("Attaching track:", track.kind, "to:", remoteId)

  let container = document.getElementById("container-" + remoteId)
  if (!container) {
    container = document.createElement("div")
    container.id = "container-" + remoteId
    container.className = "peer-container"
    container.innerHTML = `<p class="peer-label">کاربر ${remoteId.slice(0, 6)}</p>`
    grid.appendChild(container)
  }

  if (track.kind === "video") {
    let video = document.getElementById("video-" + remoteId)
    if (!video) {
      video = document.createElement("video")
      video.id = "video-" + remoteId
      video.autoplay = true
      video.playsInline = true
      video.muted = false
      container.appendChild(video)

      // ─── fullscreen button ───
      const btn = document.createElement("button")
      btn.className = "fullscreen-btn"
      btn.textContent = "⛶"
      btn.title = "تمام صفحه"
      btn.onclick = () => toggleFullscreen(video)
      container.appendChild(btn)

      // دابل کلیک روی ویدیو هم fullscreen
      video.ondblclick = () => toggleFullscreen(video)
    }

    if (video.srcObject !== stream) {
      video.srcObject = stream
    }

    video.play().catch(err => {
      log("Video play failed:", err.message)
      video.onclick = () => video.play()
      video.style.cursor = "pointer"
      video.title = "برای پخش کلیک کن"
    })

  } else if (track.kind === "audio") {
    let audio = document.getElementById("audio-" + remoteId)
    if (!audio) {
      audio = document.createElement("audio")
      audio.id = "audio-" + remoteId
      audio.autoplay = true
      container.appendChild(audio)
    }

    if (audio.srcObject !== stream) {
      audio.srcObject = stream
    }

    audio.play().catch(err => {
      log("Audio play failed:", err.message)
      document.addEventListener("click", () => audio.play(), { once: true })
    })
  }
}

// ─── FULLSCREEN ──────────────────────────────────────────
function toggleFullscreen(element) {
  if (!document.fullscreenElement) {
    element.requestFullscreen().catch(err => {
      log("Fullscreen error:", err.message)
    })
  } else {
    document.exitFullscreen()
  }
}


// ─── SOCKET EVENTS ───────────────────────────────────────

// لیست کسایی که قبلاً تو روم بودن - ما offer میدیم (impolite)
socket.on("user-list", async users => {
  log("user-list received:", users.length, "users")
  for (const user of users) {
    if (user.id === socket.id) continue
    createPeer(user.id, false) // impolite - ما offer میدیم
  }
})

// کسی تازه اومد - اون offer میده، ما polite هستیم
socket.on("user-joined", user => {
  log("user-joined:", user.id)
  createPeer(user.id, true) // polite - منتظر offer میمونیم
})

// offer گرفتیم
socket.on("offer", async ({ from, offer }) => {
  log("Offer from:", from)

  const pc = createPeer(from, true)
  const offerCollision = pc._makingOffer() ||
    pc.signalingState !== "stable"

  if (!pc._polite && offerCollision) {
    log("Ignoring colliding offer (impolite)")
    return
  }

  try {
    await pc.setRemoteDescription(new RTCSessionDescription(offer))
    await pc.setLocalDescription()
    socket.emit("answer", { to: from, answer: pc.localDescription })
  } catch (err) {
    log("Error handling offer:", err.message)
  }
})

// answer گرفتیم
socket.on("answer", async ({ from, answer }) => {
  log("Answer from:", from)
  const pc = peers.get(from)
  if (!pc) return

  try {
    await pc.setRemoteDescription(new RTCSessionDescription(answer))
  } catch (err) {
    log("Error handling answer:", err.message)
  }
})

// ICE candidate
socket.on("ice-candidate", async ({ from, candidate }) => {
  const pc = peers.get(from)

  if (!pc || !pc.remoteDescription) {
    // هنوز remote description نداریم، ذخیره کن
    log("Queuing ICE candidate for:", from)
    if (!pendingCandidates.has(from)) {
      pendingCandidates.set(from, [])
    }
    pendingCandidates.get(from).push(candidate)
    return
  }

  try {
    await pc.addIceCandidate(new RTCIceCandidate(candidate))
  } catch (err) {
    log("ICE candidate error:", err.message)
  }
})

// کسی رفت
socket.on("user-left", id => {
  log("User left:", id)
  const pc = peers.get(id)
  if (pc) pc.close()
  peers.delete(id)
  pendingCandidates.delete(id)

  const container = document.getElementById("container-" + id)
  if (container) container.remove()
})

// ─── SCREEN SHARE ────────────────────────────────────────
document.getElementById("screenBtn").onclick = async () => {
  if (isScreenSharing) {
    log("Already screen sharing")
    return
  }

  try {
    const screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        cursor: "always",
        displaySurface: "monitor"
      },
      audio: true
    })

    isScreenSharing = true
    log("Screen stream tracks:", screenStream.getTracks().map(t => t.kind))

    const videoTrack = screenStream.getVideoTracks()[0]

    // نمایش به خودت
    localVideo.srcObject = screenStream

    // به همه peer ها بفرست
    for (const [id, pc] of peers) {
      const senders = pc.getSenders()
      const videoSender = senders.find(s => s.track?.kind === "video")

      if (videoSender) {
        log("Replacing video track for:", id)
        await videoSender.replaceTrack(videoTrack)
      } else {
        log("Adding video track for:", id)
        pc.addTrack(videoTrack, screenStream)
        // onnegotiationneeded خودش fire میشه
      }
    }

    // وقتی تموم شد
    videoTrack.onended = async () => {
      log("Screen share ended")
      isScreenSharing = false
      localVideo.srcObject = localStream

      for (const [id, pc] of peers) {
        const videoSender = pc.getSenders().find(s => s.track?.kind === "video")
        if (!videoSender) continue

        const camTrack = localStream.getVideoTracks()[0]
        if (camTrack) {
          await videoSender.replaceTrack(camTrack)
        } else {
          await videoSender.replaceTrack(null)
        }
      }
    }

  } catch (err) {
    isScreenSharing = false
    log("Screen share error:", err.message)
  }
}

// ─── MUTE ────────────────────────────────────────────────
document.getElementById("muteBtn").onclick = () => {
  const track = localStream.getAudioTracks()[0]
  if (!track) {
    alert("میکروفون در دسترس نیست")
    return
  }
  track.enabled = !track.enabled
  const btn = document.getElementById("muteBtn")
  btn.textContent = track.enabled ? "Mute" : "Unmute"
  btn.classList.toggle("active", !track.enabled)
}

// ─── CHAT ────────────────────────────────────────────────
document.getElementById("sendBtn").onclick = sendMessage

document.getElementById("msgBox").onkeydown = e => {
  if (e.key === "Enter") sendMessage()
}

function sendMessage() {
  const box = document.getElementById("msgBox")
  const msg = box.value.trim()
  if (!msg) return
  socket.emit("chat", msg)
  box.value = ""
}

socket.on("chat", ({ user, message }) => {
  const messages = document.getElementById("messages")
  const div = document.createElement("div")
  div.className = user === username ? "msg-mine" : "msg-other"
  div.textContent = `${user}: ${message}`
  messages.appendChild(div)
  messages.scrollTop = messages.scrollHeight
})

// ─── INIT ─────────────────────────────────────────────────
start()
