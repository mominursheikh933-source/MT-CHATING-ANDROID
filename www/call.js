let callValueListener = null;

function showCallScreen(){
  $("callOverlay").classList.remove("hidden");
}

function hideCallScreen(){
  $("callOverlay").classList.add("hidden");
  $("activeCallBox").classList.add("hidden");
  $("localVideo").srcObject = null;
  $("remoteVideo").srcObject = null;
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

  localStream = await navigator.mediaDevices.getUserMedia({
    audio:true,
    video:type === "video"
  });

  $("localVideo").srcObject = localStream;
  $("localVideo").classList.toggle("hidden", type !== "video");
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
  clearTimeout(callTimeout);
  callTimeout = null;

  stopCallListeners();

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

