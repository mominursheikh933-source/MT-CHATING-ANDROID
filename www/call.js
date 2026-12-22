let callValueListener = null;

let callAudioPlugin = null;
let speakerEnabled = false;
let cameraFacing = "user";

function getCallAudioPlugin(){
  if(!window.Capacitor || !window.Capacitor.isNativePlatform()) return null;
  if(!callAudioPlugin){
    callAudioPlugin = window.Capacitor.registerPlugin("CallAudio");
  }
  return callAudioPlugin;
}

async function startCallAudio(){
  speakerEnabled = false;
  const plugin = getCallAudioPlugin();
  if(plugin){
    try{
      await plugin.startCallAudio();
    }catch(error){
      console.warn("Call audio setup failed:", error);
    }
  }
  updateSpeakerButton();
}

async function toggleCallSpeaker(){
  const plugin = getCallAudioPlugin();
  if(!plugin) return;

  const nextState = !speakerEnabled;
  try{
    await plugin.setSpeaker({enabled: nextState});
    speakerEnabled = nextState;
    updateSpeakerButton();
  }catch(error){
    console.error("Speaker change failed:", error);
  }
}

function updateSpeakerButton(){
  const button = $("speakerToggle");
  if(button){
    button.textContent = speakerEnabled ? "🔊 Speaker On" : "🔈 Speaker Off";
  }
}

async function stopCallAudio(){
  const plugin = getCallAudioPlugin();
  speakerEnabled = false;
  if(plugin){
    try{
      await plugin.stopCallAudio();
    }catch(error){
      console.warn("Call audio reset failed:", error);
    }
  }
  updateSpeakerButton();
}


let callRingtone = null;

function playCallRingtone(){
  stopCallRingtone();
  callRingtone = new Audio("MT-LOVE-Ringtone.mp3");
  callRingtone.loop = true;
  callRingtone.play().catch(error=>console.warn("Ringtone playback failed:",error));
}

function stopCallRingtone(){
  if(callRingtone){
    callRingtone.pause();
    callRingtone.currentTime = 0;
    callRingtone = null;
  }
}

let ringbackContext = null;
let ringbackTimer = null;

function playOutgoingRingback(){
  stopOutgoingRingback();
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if(!AudioCtx) return;
  try{
    ringbackContext = new AudioCtx();
    const ring = ()=>{
      if(!ringbackContext || ringbackContext.state === "closed") return;
      const ctx = ringbackContext;
      [0,0.65].forEach(delay=>{
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = ctx.currentTime + delay;
        oscillator.type = "sine";
        oscillator.frequency.value = 440;
        gain.gain.setValueAtTime(0.0001,start);
        gain.gain.exponentialRampToValueAtTime(0.18,start+0.04);
        gain.gain.setValueAtTime(0.18,start+0.28);
        gain.gain.exponentialRampToValueAtTime(0.0001,start+0.38);
        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(start);
        oscillator.stop(start+0.4);
      });
    };
    ring();
    ringbackTimer = setInterval(ring,3000);
    ringbackContext.resume().catch(console.warn);
  }catch(error){
    console.warn("Ringback playback failed:",error);
    stopOutgoingRingback();
  }
}

function stopOutgoingRingback(){
  if(ringbackTimer){
    clearInterval(ringbackTimer);
    ringbackTimer = null;
  }
  if(ringbackContext){
    const ctx = ringbackContext;
    ringbackContext = null;
    ctx.close().catch(console.warn);
  }
}

function showCallScreen(){
  $("callOverlay").classList.remove("hidden");
}

function hideCallScreen(){
  $("callOverlay").classList.add("hidden");
  $("activeCallBox").classList.add("hidden");
  $("localVideo").srcObject = null;
  $("remoteVideo").srcObject = null;
}

function updateCameraButton(){
  const button = $("cameraToggle");
  if(button){
    button.textContent = cameraFacing === "user"
      ? "🔄 Back Camera"
      : "🔄 Front Camera";
  }
}

async function switchCallCamera(){
  if(!localStream || !peerConnection) return;

  const oldTrack = localStream.getVideoTracks()[0];
  if(!oldTrack) return;

  const nextFacing = cameraFacing === "user" ? "environment" : "user";
  let newStream = null;

  try{
    newStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {facingMode: {ideal: nextFacing}}
    });

    const newTrack = newStream.getVideoTracks()[0];
    if(!newTrack) throw new Error("নতুন ক্যামেরা চালু করা যায়নি");

    const sender = peerConnection.getSenders().find(
      item => item.track && item.track.kind === "video"
    );

    if(!sender) throw new Error("ভিডিও সংযোগ পাওয়া যায়নি");

    await sender.replaceTrack(newTrack);

    localStream.removeTrack(oldTrack);
    localStream.addTrack(newTrack);

    $("localVideo").srcObject = localStream;
    cameraFacing = nextFacing;
    updateCameraButton();

    oldTrack.stop();
  }catch(error){
    if(newStream){
      newStream.getTracks().forEach(track => track.stop());
    }
    console.error("Camera switch failed:", error);
    $("chatStatus").textContent =
      "ক্যামেরা পরিবর্তন করা যায়নি: " + error.message;
  }
}

function createPeerConnection(candidatePath){
  peerConnection = new RTCPeerConnection({
    iceServers: [
      {urls:"stun:stun.l.google.com:19302"},
      {urls:"stun:stun1.l.google.com:19302"}
    ]
  });

  remoteStream = new MediaStream();
  $("remoteVideo").srcObject = remoteStream;

  peerConnection.ontrack = event => {
    event.streams[0].getTracks().forEach(track => {
      if(!remoteStream.getTracks().some(t => t.id === track.id)){
        remoteStream.addTrack(track);
      }
    });
  };

  localStream.getTracks().forEach(track => {
    peerConnection.addTrack(track, localStream);
  });

  peerConnection.onicecandidate = event => {
    if(event.candidate && activeCallRef){
      activeCallRef.child(candidatePath).push({candidate:event.candidate.candidate,sdpMid:event.candidate.sdpMid,sdpMLineIndex:event.candidate.sdpMLineIndex,usernameFragment:event.candidate.usernameFragment});
    }
  };
}

async function prepareMedia(type){
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    throw new Error("Camera/Microphone পাওয়া যাচ্ছে না");
  }

  cameraFacing = "user";

  localStream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: type === "video"
      ? {facingMode: {ideal: cameraFacing}}
      : false
  });

  $("localVideo").srcObject = localStream;
  $("localVideo").classList.toggle("hidden", type !== "video");

  const cameraButton = $("cameraToggle");
  if(cameraButton){
    cameraButton.classList.toggle("hidden", type !== "video");
  }
  updateCameraButton();
}

async function listenForCandidates(path){
  const ref = activeCallRef.child(path);

  const fn = snapshot => {
    const candidate = snapshot.val();
    if(!candidate) return;

    const ice = new RTCIceCandidate(candidate);

    if(peerConnection && peerConnection.remoteDescription){
      peerConnection.addIceCandidate(ice).catch(console.error);
    }else{
      pendingCandidates.push(ice);
    }
  };

  ref.on("child_added", fn);

  if(path === "callerCandidates"){
    callerCandidatesListener = {ref, fn};
  }else{
    receiverCandidatesListener = {ref, fn};
  }
}

async function applyPendingCandidates(){
  if(!peerConnection || !peerConnection.remoteDescription) return;

  const items = pendingCandidates.splice(0);

  for(const candidate of items){
    try{
      await peerConnection.addIceCandidate(candidate);
    }catch(error){
      console.error(error);
    }
  }
}

function stopCallListeners(){
  if(activeCallRef && callValueListener){
    activeCallRef.off("value", callValueListener);
  }

  if(callerCandidatesListener){
    callerCandidatesListener.ref.off(
      "child_added",
      callerCandidatesListener.fn
    );
    callerCandidatesListener = null;
  }

  if(receiverCandidatesListener){
    receiverCandidatesListener.ref.off(
      "child_added",
      receiverCandidatesListener.fn
    );
    receiverCandidatesListener = null;
  }
}

function watchCallStatus(){
  callValueListener = snapshot => {
    const data = snapshot.val();
    if(!data) return;

    if(data.status === "rejected" || data.status === "ended"){
      cleanupCall();
      return;
    }
    if(data.status === "accepted"){
      stopOutgoingRingback();
      clearTimeout(callTimeout);
      callTimeout = null;
    }

    if(
      data.answer &&
      currentCallRole === "caller" &&
      peerConnection &&
      !peerConnection.remoteDescription
    ){
      peerConnection.setRemoteDescription(
        new RTCSessionDescription(data.answer)
      ).then(applyPendingCandidates).catch(console.error);
    }
  };

  activeCallRef.on("value", callValueListener);
}

async function startCall(type){
  const user = auth.currentUser;

  if(!user || !activeOtherUid || currentCallId) return;

  try{
    $("callTitle").textContent = "Calling...";
    $("callName").textContent = $("chatTitle").textContent;
    $("callType").textContent = type === "video" ? "ভিডিও কল" : "ভয়েস কল";
    $("callStatus").textContent = "সংযোগ তৈরি হচ্ছে...";
    showCallScreen();
    $("activeCallBox").classList.remove("hidden");

    currentCallRole = "caller";
    pendingCandidates = [];

    await startCallAudio();
    await prepareMedia(type);

    const callRef = database.ref("calls").push();
    currentCallId = callRef.key;
    activeCallRef = callRef;

    await callRef.set({
      callerId: user.uid,
      receiverId: activeOtherUid,
      callerName: user.displayName || user.email || "MT LOVE User",
      type: type,
      status: "ringing",
      createdAt: firebase.database.ServerValue.TIMESTAMP
    });

    createPeerConnection("callerCandidates");

    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);

    await callRef.update({
      offer: {type: offer.type, sdp: offer.sdp}
    });

    await database.ref(
      "incomingCalls/" + activeOtherUid + "/" + currentCallId
    ).set(true);

    playOutgoingRingback();
    await listenForCandidates("receiverCandidates");
    watchCallStatus();

    $("callStatus").textContent = "অন্য ব্যবহারকারী কল ধরার অপেক্ষায়...";

    callTimeout = setTimeout(()=>{
      if(currentCallId) endCall();
    },45000);

  }catch(error){
    $("chatStatus").textContent = "কল শুরু করা যায়নি: " + error.message;
    await cleanupCall();
  }
}

async function acceptCall(){
  stopCallRingtone();
  if(!currentCallId || !activeCallRef) return;

  try{
    clearTimeout(callTimeout);
    currentCallRole = "receiver";
    pendingCandidates = [];

    const snapshot = await activeCallRef.once("value");
    const data = snapshot.val();

    if(!data || data.status !== "ringing"){
      throw new Error("কলটি আর চালু নেই।");
    }

    $("callTitle").textContent = "Connected";
    await startCallAudio();
    await prepareMedia(data.type);

    createPeerConnection("receiverCandidates");

    await peerConnection.setRemoteDescription(
      new RTCSessionDescription(data.offer)
    );

    await applyPendingCandidates();

    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);

    await activeCallRef.update({
      answer: {type: answer.type, sdp: answer.sdp},
      status: "accepted"
    });

    await listenForCandidates("callerCandidates");
    watchCallStatus();

    $("activeCallBox").classList.remove("hidden");
    $("callStatus").textContent = "কল চলছে...";

  }catch(error){
    $("callStatus").textContent = "কল ধরতে সমস্যা: " + error.message;
  }
}

async function rejectCall(){
  stopCallRingtone();
  if(!activeCallRef) return;

  try{
    await activeCallRef.update({status:"rejected"});
    await cleanupCall();
  }catch(error){
    $("callStatus").textContent = "কল বাতিল করা যায়নি: " + error.message;
  }
}

async function endCall(){
  if(!activeCallRef){
    await cleanupCall();
    return;
  }

  try{
    await activeCallRef.update({status:"ended"});
  }catch(error){
    console.error(error);
  }

  await cleanupCall();
}

async function cleanupCall(){
  stopCallRingtone();
  stopOutgoingRingback();
  clearTimeout(callTimeout);
  callTimeout = null;

  stopCallListeners();
  await stopCallAudio();

  if(localStream){
    localStream.getTracks().forEach(track=>track.stop());
  }

  if(peerConnection){
    peerConnection.close();
  }

  const callId = currentCallId;
  const role = currentCallRole;
  const otherUid = activeOtherUid;
  const user = auth.currentUser;

  if(callId && user){
    const targetUid = role === "caller" ? otherUid : user.uid;

    if(targetUid){
      database.ref("incomingCalls/"+targetUid+"/"+callId)
        .remove().catch(console.error);
    }
  }

  peerConnection = null;
  localStream = null;
  remoteStream = null;
  currentCallId = null;
  currentCallRole = null;
  activeCallRef = null;
  pendingCandidates = [];

  cameraFacing = "user";
  const cameraButton = $("cameraToggle");
  if(cameraButton) cameraButton.classList.add("hidden");

  hideCallScreen();
}


let incomingCallRef = null;

function startIncomingCallListener(user){
  if(incomingCallRef && incomingCallListener){
    incomingCallRef.off("child_added", incomingCallListener);
  }

  incomingCallRef = database.ref("incomingCalls/"+user.uid);

  incomingCallListener = async snapshot => {
    const callId = snapshot.key;

    if(!snapshot.val() || currentCallId) return;

    try{
      const callRef = database.ref("calls/"+callId);
      const callSnapshot = await callRef.once("value");
      const data = callSnapshot.val();

      if(!data || data.status !== "ringing" ||
         data.receiverId !== user.uid){
        snapshot.ref.remove().catch(console.error);
        return;
      }

      if(currentCallId) return;

      currentCallId = callId;
      activeCallRef = callRef;
      currentCallRole = "receiver";

      $("callTitle").textContent = "Incoming Call";
      $("callName").textContent = data.callerName || "Unknown User";
      $("callType").textContent =
        data.type === "video" ? "📹 ভিডিও কল" : "📞 ভয়েস কল";
      $("callStatus").textContent = "আপনার কাছে কল এসেছে";

      $("activeCallBox").classList.add("hidden");
      showCallScreen();
      playCallRingtone();

    }catch(error){
      console.error("Incoming call error:", error);
    }
  };

  incomingCallRef.on("child_added", incomingCallListener);
}

auth.onAuthStateChanged(user=>{
  if(user){
    startIncomingCallListener(user);
  }else{
    if(incomingCallRef && incomingCallListener){
      incomingCallRef.off("child_added", incomingCallListener);
    }

    incomingCallRef = null;
    incomingCallListener = null;
    cleanupCall();
  }
});

