/**
 * The call engine as a web page. Expo Go has no native WebRTC, but it does include a WebView, so the phone
 * runs the call inside one. The app and the page talk by messages: the app sends {cmd}, the page answers {t}.
 */
export const CALL_PAGE = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;height:100%;background:#0B1220;overflow:hidden}
#remote{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#0B1220}
#local{position:absolute;top:12px;right:16px;width:112px;height:150px;object-fit:cover;border-radius:16px;border:2px solid rgba(255,255,255,.7);transform:scaleX(-1);background:#1B2638;display:none}
</style></head><body>
<video id="remote" autoplay playsinline></video>
<video id="local" autoplay playsinline muted></video>
<script>
var pc=null,stream=null,queued=[],haveRemote=false,pendingIce=[],wantVideo=false;
function post(o){window.ReactNativeWebView.postMessage(JSON.stringify(o))}
async function flush(){var q=pendingIce;pendingIce=[];for(var i=0;i<q.length;i++){try{await pc.addIceCandidate(q[i])}catch(e){}}}
async function start(m){
  wantVideo=!!m.video;
  try{
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error('unsupported');
    stream=await navigator.mediaDevices.getUserMedia({audio:true,video:wantVideo?{facingMode:'user'}:false});
  }catch(e){
    var denied=/denied|permission|notallowed/i.test((e&&e.name)+' '+(e&&e.message));
    return post({t:'error',message:denied?'Allow the microphone (and camera for video) for this app in your phone settings to make calls.':'Could not start the microphone or camera.'});
  }
  if(wantVideo){var l=document.getElementById('local');l.srcObject=stream;l.style.display='block'}
  pc=new RTCPeerConnection({iceServers:m.ice});
  stream.getTracks().forEach(function(t){pc.addTrack(t,stream)});
  pc.onicecandidate=function(e){if(e.candidate)post({t:'signal',data:{candidate:e.candidate.toJSON()}})};
  pc.ontrack=function(e){var r=document.getElementById('remote');r.srcObject=e.streams[0];var p=r.play();if(p&&p.catch)p.catch(function(){})};
  pc.onconnectionstatechange=function(){
    if(pc.connectionState==='connected')post({t:'connected'});
    if(pc.connectionState==='failed')post({t:'failed'});
  };
  if(m.caller){var o=await pc.createOffer({});await pc.setLocalDescription(o);post({t:'signal',data:{sdp:pc.localDescription}})}
  var q=queued;queued=[];for(var i=0;i<q.length;i++)await onSignal(q[i]);
}
async function onSignal(d){
  if(!pc){queued.push(d);return}
  if(d.sdp){
    await pc.setRemoteDescription(new RTCSessionDescription(d.sdp));haveRemote=true;await flush();
    if(d.sdp.type==='offer'){var a=await pc.createAnswer();await pc.setLocalDescription(a);post({t:'signal',data:{sdp:pc.localDescription}})}
  }else if(d.candidate){
    if(haveRemote){try{await pc.addIceCandidate(d.candidate)}catch(e){}}else pendingIce.push(d.candidate);
  }
}
function setEnabled(kind,on){if(stream)(kind==='audio'?stream.getAudioTracks():stream.getVideoTracks()).forEach(function(t){t.enabled=on})}
function handle(ev){
  var m;try{m=JSON.parse(ev.data)}catch(e){return}
  if(m.cmd==='start')start(m);
  else if(m.cmd==='signal')onSignal(m.data);
  else if(m.cmd==='audio')setEnabled('audio',m.on);
  else if(m.cmd==='video'){setEnabled('video',m.on);document.getElementById('local').style.visibility=m.on?'visible':'hidden'}
  else if(m.cmd==='stop'){try{pc&&pc.close()}catch(e){}if(stream)stream.getTracks().forEach(function(t){t.stop()})}
}
window.addEventListener('message',handle);document.addEventListener('message',handle);
post({t:'ready'});
</script></body></html>`;
