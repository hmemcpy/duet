import {localCode,readCode,qrImage,scan} from './pair.js';
import {attachPlayer} from './player.js';

const $=id=>document.getElementById(id);
const now=()=>performance.now();
const format=time=>`${Math.floor(time/60)}:${String(Math.floor(time%60)).padStart(2,'0')}`;
let noticeTimer;
function notify(text){
  clearTimeout(noticeTimer);$('notice').textContent=text;$('notice').hidden=false;
  noticeTimer=setTimeout(()=>$('notice').hidden=true,5000);
}

let host,peer,control,chat,code,connected=false;
function step(title,hint){$('step').textContent=title;$('hint').textContent=hint}
function start(creator){
  host=creator;$('intro').hidden=true;$('pair').hidden=false;
  peer=new RTCPeerConnection({iceServers:[{urls:['stun:stun.l.google.com:19302','stun:stun.cloudflare.com:3478']}]});
  control=peer.createDataChannel('controls',{negotiated:true,id:0});
  chat=peer.createDataChannel('chat',{negotiated:true,id:1});
  control.onmessage=e=>receive(JSON.parse(e.data));
  chat.onmessage=e=>{if(typeof e.data==='string'&&e.data.length<=64000)showMessage(JSON.parse(e.data),false)};
  control.onopen=()=>{
    connected=true;$('setup').hidden=true;$('room').hidden=false;
    $('status').textContent='Direct • 2 online';$('status').className='live';
    pulse();setInterval(pulse,1000);
    attach();
  };
  control.onclose=lost;
  peer.onconnectionstatechange=()=>{
    if(peer.connectionState==='failed'||(connected&&peer.connectionState==='disconnected'))lost();
  };
  if(host)offer();else{
    step('Join a session','Paste the invite from your partner or choose their QR image.');$('input').hidden=false;
  }
}
function lost(){
  if(connected){
    connected=false;apply(true);$('status').className='';$('status').textContent='Offline';
    $('sync').textContent='Disconnected';$('metrics').textContent='Leave to pair again.';
    $('attach').hidden=$('controls').hidden=$('composer').hidden=true;
    port?.disconnect();port=null;peer.close();
  }else if(!$('setup').hidden){
    step('No direct connection','The network or VPN may block WebRTC. No relay was used. Start over with a fresh invite.');
    $('out').hidden=$('input').hidden=true;
  }
}
async function offer(){
  step('Finding a direct route…','Gathering connection details. This can take a few seconds.');
  try{code=await localCode(peer)}catch(e){step('Could not create code',e.message);return}
  if(connected)return;
  const image=qrImage(code);
  $('qr').hidden=$('save').hidden=!image;
  if(image)$('qr').src=image;
  $('out').hidden=false;
  if(host){
    step('Invite your partner','Share your code, then paste their reply below. Keep this panel open.');
    $('input').hidden=false;$('accept').textContent='Connect';
  }else step('Send your reply','Send this code back. You’ll connect when your partner accepts it.');
}
$('create').onclick=()=>start(true);$('join').onclick=()=>start(false);
$('back').onclick=$('leave').onclick=()=>{peer?.close();location.reload()};
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(code);notify('Copied. Paste into your private Telegram chat.')}catch{window.prompt('Copy this code',code)}
};
$('save').onclick=()=>{const a=document.createElement('a');a.href=$('qr').src;a.download=`duet-${host?'invite':'reply'}.png`;a.click()};
async function loadQR(file){
  try{const text=await scan(file);if(!text)throw Error();$('code').value=text;notify('QR read. Confirm below.')}catch{notify('Cannot read this QR. Try the original PNG or paste the text code.')}
}
$('file').onchange=e=>loadQR(e.target.files[0]);
document.onpaste=e=>{if(!$('input').hidden&&!connected&&e.clipboardData.files.length){e.preventDefault();loadQR(e.clipboardData.files[0])}};
$('input').onsubmit=async e=>{
  e.preventDefault();$('accept').disabled=true;
  try{await peer.setRemoteDescription(await readCode($('code').value.trim(),host?'answer':'offer'))}
  catch{$('accept').disabled=false;notify(`Paste a complete Duet ${host?'reply':'invite'}.`);return}
  $('input').hidden=$('out').hidden=true;
  if(host){if(!connected)step('Connecting…','Checking the direct connection.')}else await offer();
};

let port,tabId,local,partnerReady=false,remoteStall=false,offset,rtt,drift;
const send=m=>{if(control.readyState==='open')control.send(JSON.stringify(m))};
function apply(paused,time,rate=1){port?.postMessage({type:'apply',paused,time,rate})}
function action(paused,time){
  apply(paused,time);send({type:'action',paused,time,at:now()});
}
function pulse(){
  if(!connected)return;
  send({type:'ping',at:now()});
  if(local&&partnerReady&&host&&!remoteStall&&!local.stalled)send({...local,type:'timeline'});
}
function receive(m){
  if(!m||!connected)return;
  if(m.type==='ping')send({type:'pong',start:m.at,at:now()});
  if(m.type==='pong'){
    const elapsed=now()-m.start;
    if(rtt==null||elapsed<rtt*1.5+10)offset=m.at-(m.start+elapsed/2);
    rtt= Math.round(rtt==null?elapsed:rtt*.8+elapsed*.2);
  }
  if(m.type==='ready'){
    partnerReady=!!m.ready;remoteStall=false;
    if(!partnerReady)apply(true);
    if(partnerReady&&host&&local)send({...local,type:'timeline'});
  }
  if(!local||!partnerReady||!Number.isFinite(m.time)||m.time<0||typeof m.paused!=='boolean')return;
  if(m.type==='buffer'){
    remoteStall=m.stalled;
    if(!local.stalled)apply(remoteStall||m.paused,m.time);
  }
  if(m.type==='action'||(m.type==='timeline'&&!host&&!remoteStall&&!local.stalled)){
    const delay=offset==null?0:Math.max(0,Math.min(2,(now()+offset-m.at)/1000));
    const target=m.time+(m.paused?0:delay);
    const delta=target-local.time-((local.paused||local.stalled)?0:(now()-local.at)/1000);
    drift=Math.round(Math.abs(delta)*1000);
    const jump=m.type==='action'||drift>750||m.paused||local.paused;
    const adjust=jump||drift<80?0:Math.sign(delta)*(drift>250?.05:.02);
    apply(m.paused,jump?target:null,1+adjust);
  }
}
async function attach(){
  if(port||!connected)return;
  try{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});tabId=tab.id;
    const [result]=await chrome.scripting.executeScript({target:{tabId},func:attachPlayer});
    if(!result.result)notify('Start a standard video on this page, then try again.');
  }catch{notify('Click the Duet toolbar icon on your video tab, then Sync this tab.')}
}
$('attach').onclick=attach;
function detach(){
  port=null;local=null;send({type:'ready',ready:false});
  $('sync').textContent='Choose your video';$('metrics').textContent='';$('controls').hidden=true;$('attach').hidden=!connected;$('history').checked=false;
}
chrome.runtime?.onConnect.addListener(p=>{
  if(p.name!=='player'||p.sender.tab?.id!==tabId||port||!connected)return;
  port=p;p.onDisconnect.addListener(detach);
  p.onMessage.addListener(m=>{
    if(m.type==='gone'){p.disconnect();detach();return}
    if(m.type==='frames'){frames=m.frames;$('scrub').value=$('scrub').max=frames.length-1;$('scrub').hidden=frames.length===1;preview();return}
    if(m.type==='blocked'){$('history').checked=false;notify('This video blocks frame capture. No image was shared.');return}
    if(m.type==='autoplay'){action(true,local.time);notify('Press play on the video to allow playback.');return}
    const first=!local;local={...m,at:now()};
    if(first){send({type:'ready',ready:true});$('controls').hidden=false;$('attach').hidden=true}
    if(partnerReady&&(m.type==='action'||m.type==='buffer'))send(local);
    $('play').textContent=m.paused?'Play':'Pause';
    $('sync').textContent=!partnerReady?'Waiting for partner’s video':remoteStall?'Partner buffering':m.stalled?'Buffering':m.paused?'Paused':'Playing together';
    $('metrics').textContent=[format(m.time),rtt!=null?`${rtt} ms round trip`:'',drift!=null?`${drift} ms drift`:''].filter(Boolean).join(' · ');
  });
});
$('play').onclick=()=>action(!local.paused,local.time);
$('capture').onclick=()=>port.postMessage({type:'capture'});
$('history').onchange=e=>port.postMessage({type:'history',keep:e.target.checked});

let frames=[],selected;
const canvas=$('frame'),ctx=canvas.getContext('2d');
async function preview(){
  const frame=frames[$('scrub').value];selected=null;
  const img=new Image();img.src=frame.image;await img.decode();
  if(frames[$('scrub').value]!==frame)return;
  selected=frame;canvas.width=img.width;canvas.height=img.height;ctx.drawImage(img,0,0);
  $('stamp').textContent=`${format(frame.time)} · Drag to draw`;$('preview').hidden=false;
}
$('scrub').oninput=preview;
$('discard').onclick=()=>{frames=[];selected=null;canvas.width=0;$('preview').hidden=true};
canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId);ctx.beginPath();ctx.strokeStyle='#ffdc47';ctx.lineWidth=canvas.width/120;ctx.lineCap='round';
  ctx.moveTo(e.offsetX*canvas.width/canvas.clientWidth,e.offsetY*canvas.height/canvas.clientHeight);
};
canvas.onpointermove=e=>{
  if(!canvas.hasPointerCapture(e.pointerId))return;
  ctx.lineTo(e.offsetX*canvas.width/canvas.clientWidth,e.offsetY*canvas.height/canvas.clientHeight);ctx.stroke();
};
function showMessage(m,mine){
  if(!m||typeof m.text!=='string')return;
  const item=document.createElement('article'),meta=document.createElement('small');
  if(mine)item.className='mine';meta.textContent=mine?'You':'Partner';item.append(meta);
  if(Number.isFinite(m.time)&&m.time>=0){
    const jump=document.createElement('button');jump.className='link';jump.textContent=format(m.time);jump.title='Pause both here';
    jump.onclick=()=>{if(local&&connected)action(true,m.time)};meta.append(' · ',jump);
  }
  if(typeof m.image==='string'&&m.image.startsWith('data:image/jpeg;base64,')){
    const img=new Image();img.src=m.image;img.alt='Shared video frame';img.onload=()=>log.scrollTop=log.scrollHeight;item.append(img);
  }
  item.append(m.text);const log=$('log');log.append(item);if(log.children.length>100)log.firstChild.remove();log.scrollTop=log.scrollHeight;
}
function post(text,frame){
  if(!text&&!frame)return;
  if(chat.readyState!=='open'||chat.bufferedAmount>64000){notify('Chat is busy. Try again shortly.');return}
  const m={text,time:frame?.time??local?.time};
  if(frame){
    for(const quality of [.8,.6,.4,.2,.1]){
      m.image=canvas.toDataURL('image/jpeg',quality);
      if(m.image.length<52000)break;
    }
  }
  const data=JSON.stringify(m);
  if(new TextEncoder().encode(data).length>Math.min(64000,peer.sctp.maxMessageSize)){notify('Frame too large. Try a different frame.');return}
  chat.send(data);showMessage(m,true);return true;
}
$('composer').onsubmit=e=>{
  e.preventDefault();if(post($('message').value.trim(),selected)){$('message').value='';$('discard').click()}
};
$('reactions').onclick=e=>{if(e.target.tagName==='BUTTON')post(e.target.textContent)};
