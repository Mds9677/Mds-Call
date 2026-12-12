
(async () => {
  const base = "https://www.gstatic.com/firebasejs/11.6.1/";

  const { getApp } = await import(base + "firebase-app.js");
  const { getAuth, onAuthStateChanged } =
    await import(base + "firebase-auth.js");
  const {
    getFirestore, collection, doc, addDoc,
    query, where, onSnapshot, updateDoc
  } = await import(base + "firebase-firestore.js");

  const app = getApp();
  const auth = getAuth(app);
  const db = getFirestore(app);
  const status = document.getElementById("status");
  const panel = document.createElement("div");
  status.after(panel);

  let user, peer, stream, activeId;
  let callUnsub, iceUnsub, inboxUnsub;
  let busy = false;
  const handled = new Set();

  const audio = document.createElement("audio");
  audio.autoplay = true;
  audio.playsInline = true;
  document.body.appendChild(audio);

  function show(message) {
    status.textContent = message;
  }

  function button(label, action) {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText =
      "padding:12px;margin:6px;background:#1769aa;" +
      "color:white;border:0;border-radius:8px";
    b.onclick = action;
    panel.appendChild(b);
  }

  function reset() {
    if (callUnsub) callUnsub();
    if (iceUnsub) iceUnsub();
    callUnsub = iceUnsub = null;
    if (peer) peer.close();
    if (stream) stream.getTracks().forEach(t => t.stop());
    peer = stream = null;
    activeId = null;
    busy = false;
    audio.srcObject = null;
    panel.innerHTML = "";
    show("Ready");
  }

  async function endCall() {
    const id = activeId;
    reset();
    if (id) {
      try {
        await updateDoc(doc(db, "calls", id), {
          status: "ended"
        });
      } catch (e) {
        console.error(e);
      }
    }
  }

  async function prepare(id, role) {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: true
    });

    peer = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" }
      ]
    });

    stream.getTracks().forEach(track =>
      peer.addTrack(track, stream)
    );

    peer.ontrack = e => {
      audio.srcObject = e.streams[0];
      audio.play().catch(console.warn);
    };

    peer.onconnectionstatechange = () => {
      if (!peer) return;
      if (peer.connectionState === "connected") {
        show("Voice call connected");
      } else if (peer.connectionState === "failed") {
        show("Connection failed");
      }
    };

    const own = role === "caller"
      ? "callerCandidates" : "receiverCandidates";
    const remote = role === "caller"
      ? "receiverCandidates" : "callerCandidates";

    peer.onicecandidate = async e => {
      if (!e.candidate) return;
      try {
        await addDoc(
          collection(db, "calls", id, own),
          e.candidate.toJSON()
        );
      } catch (err) {
        console.error(err);
      }
    };

    const pending = [];
    iceUnsub = onSnapshot(
      collection(db, "calls", id, remote),
      snap => {
        snap.docChanges().forEach(change => {
          if (change.type !== "added") return;
          const candidate = new RTCIceCandidate(
            change.doc.data()
          );
          if (peer && peer.remoteDescription) {
            peer.addIceCandidate(candidate)
              .catch(console.error);
          } else {
            pending.push(candidate);
          }
        });
      }
    );

    return async () => {
      while (pending.length && peer) {
        await peer.addIceCandidate(pending.shift());
      }
    };
  }

  async function startCall(number) {
    if (busy || !user) return;
    const digits = String(number).replace(/\D/g, "");
    const to = "+91" + digits.slice(-10);

    if (!/^\+91[6-9]\d{9}$/.test(to) ||
        to === user.phoneNumber) {
      show("Invalid mobile number");
      return;
    }

    busy = true;
    show("Connecting voice call...");
    panel.innerHTML = "";

    try {
      const ref = await addDoc(collection(db, "calls"), {
        caller: user.phoneNumber,
        receiver: to,
        status: "ringing",
        createdAt: Date.now()
      });

      activeId = ref.id;
      const flush = await prepare(ref.id, "caller");
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);

      await updateDoc(ref, {
        offer: {
          type: offer.type,
          sdp: offer.sdp
        }
      });

      button("End Call", endCall);

      callUnsub = onSnapshot(ref, async snap => {
        if (!snap.exists() || !peer) return;
        const data = snap.data();

        if (["ended", "rejected"].includes(data.status)) {
          reset();
          show("Call ended");
          return;
        }

        if (data.answer && !peer.remoteDescription) {
          await peer.setRemoteDescription(
            new RTCSessionDescription(data.answer)
          );
          await flush();
          show("Connecting audio...");
        }
      });
    } catch (e) {
      console.error(e);
      reset();
      show("Call error: " + e.message);
    }
  }

  async function acceptCall(id, data) {
    if (busy) return;
    busy = true;
    activeId = id;
    panel.innerHTML = "";
    show("Answering call...");

    try {
      const flush = await prepare(id, "receiver");
      await peer.setRemoteDescription(
        new RTCSessionDescription(data.offer)
      );
      await flush();

      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);

      const ref = doc(db, "calls", id);
      await updateDoc(ref, {
        answer: {
          type: answer.type,
          sdp: answer.sdp
        },
        status: "accepted"
      });

      button("End Call", endCall);

      callUnsub = onSnapshot(ref, snap => {
        if (snap.exists() &&
            snap.data().status === "ended") {
          reset();
          show("Call ended");
        }
      });
    } catch (e) {
      console.error(e);
      await endCall();
      show("Answer error: " + e.message);
    }
  }

  function listenForCalls() {
    const q = query(
      collection(db, "calls"),
      where("receiver", "==", user.phoneNumber),
      where("status", "==", "ringing")
    );

    inboxUnsub = onSnapshot(q, snap => {
      snap.docChanges().forEach(change => {
        const id = change.doc.id;
        const data = change.doc.data();

        if (!data.offer || busy || handled.has(id)) {
          return;
        }
        if (data.status !== "ringing") return;

        handled.add(id);
        show("Incoming call from " + data.caller);
        panel.innerHTML = "";

        button("Accept", () => acceptCall(id, data));
        button("Reject", async () => {
          await updateDoc(doc(db, "calls", id), {
            status: "rejected"
          });
          panel.innerHTML = "";
          show("Ready");
        });
      });
    }, e => {
      show("Firestore error: " + e.message);
    });
  }

  window.addEventListener("mds-start-call", e => {
    startCall(e.detail.number);
  });

  onAuthStateChanged(auth, current => {
    if (inboxUnsub) inboxUnsub();
    user = current;
    if (user && user.phoneNumber) listenForCalls();
  });
})();

