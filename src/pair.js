import QRCode from 'qrcode-generator';
import jsQR from 'jsqr';

export async function localCode(peer){
  await peer.setLocalDescription();
  // Manual signaling must include candidates in the same message as the SDP.
  if(peer.iceGatheringState!=='complete') await new Promise(resolve=>{
    const done=()=>{clearTimeout(timer);peer.onicegatheringstatechange=null;resolve()};
    const timer=setTimeout(done,6500);
    peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')done()};
  });
  const {type,sdp}=peer.localDescription;
  if(!sdp.includes('a=candidate:')) throw Error('No network route found. Check WebRTC settings and start over.');
  const compressed=new Blob([sdp]).stream().pipeThrough(new CompressionStream('deflate'));
  const data=new Uint8Array(await new Response(compressed).arrayBuffer());
  return `duet1:${type}:${btoa(String.fromCharCode(...data))}`;
}

export async function readCode(code,type){
  const prefix=`duet1:${type}:`;
  if(!code.startsWith(prefix)||code.length>16000)throw Error('Wrong code');
  const data=Uint8Array.from(atob(code.slice(prefix.length)),c=>c.charCodeAt(0));
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  let sdp='';
  for await(const chunk of stream){
    sdp+=new TextDecoder().decode(chunk);
    if(sdp.length>32000)throw Error('Code too long');
  }
  if(!sdp.includes('m=application ')||/^m=(?!application )/m.test(sdp))throw Error('Data only');
  return {type,sdp};
}

export function qrImage(code){
  if(code.length>2331)return null;
  const qr=QRCode(0,'M');qr.addData(code);qr.make();
  const canvas=document.createElement('canvas');
  const n=qr.getModuleCount();
  canvas.width=canvas.height=(n+8)*8;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='black';
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*8,(y+4)*8,8,8);
  return canvas.toDataURL();
}

export async function scan(file){
  const image=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1600/Math.max(image.width,image.height));
  const w=canvas.width=image.width*scale,h=canvas.height=image.height*scale;
  const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,w,h);image.close();
  return jsQR(ctx.getImageData(0,0,w,h).data,w,h)?.data;
}
