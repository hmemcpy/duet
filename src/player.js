// Chrome runs this function in an isolated world on the tab the user selected.
export function attachPlayer(){
  const area=v=>v.clientWidth*v.clientHeight;
  const video=[...document.querySelectorAll('video')].filter(v=>v.readyState&&area(v)&&Number.isFinite(v.duration)).sort((a,b)=>area(b)-area(a))[0];
  if(!video)return false;
  const port=chrome.runtime.connect({name:'player'});
  const abort=new AbortController();
  const initialRate=video.playbackRate;
  let remoteSeek=false,expectedPause=null,stalled=false,keep=false,lastSample=-Infinity,frames=[];
  const state=(type)=>port.postMessage({type,time:video.currentTime,paused:video.paused,stalled});
  function status(){
    if(!video.isConnected){port.postMessage({type:'gone'});return}
    const waiting=!video.paused&&!video.seeking&&video.readyState<3;
    if(waiting!==stalled){stalled=waiting;state('buffer')}
    state('tick');
    if(keep&&!video.paused&&performance.now()-lastSample>=990){
      lastSample=performance.now();
      const frame=snapshot();
      if(frame){frames.push(frame);if(frames.length>15)frames.shift()}
    }
  }
  function snapshot(){
    try{
      if(video.mediaKeys||!video.videoWidth)throw Error();
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,800/Math.max(video.videoWidth,video.videoHeight));
      canvas.width=video.videoWidth*scale;canvas.height=video.videoHeight*scale;
      canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
      return {time:video.currentTime,image:canvas.toDataURL('image/jpeg',.8)};
    }catch{
      keep=false;frames=[];port.postMessage({type:'blocked'});
    }
  }
  for(const ev of ['play','pause','seeked','waiting','playing','canplay'])video.addEventListener(ev,()=>{
    if(ev==='seeked'){
      if(!remoteSeek)state('action');
      remoteSeek=false;
    }else if(ev==='play'||ev==='pause'){
      if(video.paused!==expectedPause)state('action');
      expectedPause=null;
    }
    status();
  },{signal:abort.signal});
  port.onMessage.addListener(m=>{
    if(m.type==='history'){keep=m.keep;frames=[];lastSample=-Infinity}
    if(m.type==='capture'){
      const frame=snapshot();if(frame)port.postMessage({type:'frames',frames:[...frames,frame]});
    }
    if(m.type==='apply'){
      if(m.time!=null&&Math.abs(video.currentTime-m.time)>.04){remoteSeek=true;video.currentTime=m.time}
      if(video.playbackRate!==m.rate)video.playbackRate=m.rate;
      if(video.paused!==m.paused){
        expectedPause=m.paused;
        if(m.paused)video.pause();
        else video.play().catch(e=>{if(e.name==='NotAllowedError'&&!abort.signal.aborted){expectedPause=null;port.postMessage({type:'autoplay'})}});
      }
    }
  });
  const timer=setInterval(status,250);
  port.onDisconnect.addListener(()=>{abort.abort();clearInterval(timer);video.playbackRate=initialRate;frames=[]});
  status();return true;
}
