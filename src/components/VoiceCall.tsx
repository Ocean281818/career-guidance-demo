import {useEffect,useRef,useState} from 'react'
import {getToken} from '../lib/api'
import {Icon} from './Icon'

export type VoiceDevice = {audio:AudioContext;stream:MediaStream; release:()=>void}

// Start audio while the user gesture is still active, before awaiting the first AI turn.
export async function prepareVoice(signal:AbortSignal):Promise<VoiceDevice> {
  if(!navigator.mediaDevices?.getUserMedia||!window.AudioWorkletNode||!window.AudioContext)
    throw Error('浏览器不支持语音，请使用支持麦克风的浏览器或选择文字面试。')
  const audio=new AudioContext()
  let stream:MediaStream|undefined
  function release(){
    signal.removeEventListener('abort',release)
    stream?.getTracks().forEach(t=>t.stop())
    if(audio.state!=='closed')void audio.close()
  }
  signal.addEventListener('abort',release,{once:true})
  try{
    await audio.resume()
    signal.throwIfAborted()
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1},video:false})
    signal.throwIfAborted()
    stream.getAudioTracks().forEach(t=>{t.enabled=false})
    await audio.audioWorklet.addModule('/voice-input.js')
    signal.throwIfAborted()
    return {audio,stream,release}
  }catch(e){
    release()
    if(e instanceof DOMException&&e.name==='NotAllowedError')throw Error('麦克风权限未开启。请在浏览器中允许使用麦克风，或选择文字面试。')
    throw Error('无法启用语音，请检查麦克风和浏览器设置，或选择文字面试。')
  }
}

export function PauseSelect({pause,onChange,disabled}:{pause:number;onChange:(n:number)=>void;disabled?:boolean}){
  return <select aria-label="回答停顿时长" value={pause} disabled={disabled} onChange={e=>onChange(Number(e.target.value))}><option value={30}>停顿 1.2 秒</option><option value={45}>停顿 1.8 秒</option><option value={75}>停顿 3 秒</option></select>
}

type Props={ takeDevice:()=>VoiceDevice|undefined; pause:number;setPause:(value:number)=>void; onConnection:(value:boolean)=>void; id:number; question:string; disabled:boolean; onAnswer:(text:string)=>Promise<boolean>; draft:(text:string)=>void }
type Call={ close:()=>void; mute:(value:boolean)=>void }
const clean=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')

export function VoiceCall({takeDevice,pause,setPause,id,onConnection,question,disabled,onAnswer,draft}:Props){
  const call=useRef<Call|undefined>(undefined)
  const latest=useRef({onAnswer,draft,question})
  latest.current={onAnswer,draft,question}
  const [status,setStatus]=useState('')
  const [subtitle,setSubtitle]=useState('')
  const [muted,setMuted]=useState(false)
  const meter=useRef<HTMLDivElement>(null)
  const caption=useRef<HTMLParagraphElement>(null)
  useEffect(()=>{if(caption.current)caption.current.scrollTop=caption.current.scrollHeight},[subtitle])
  const [seconds,setSeconds]=useState(0)
  const [error,setError]=useState('')
  useEffect(()=>{
    const prepared=takeDevice()
    if(prepared)void connect(prepared)
    const exit=()=>call.current?.close()
    const hide=()=>{if(document.hidden)exit()}
    window.addEventListener('pagehide',exit)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      window.removeEventListener('pagehide',exit)
      document.removeEventListener('visibilitychange',hide)
      exit()
    }
  },[id])
  const connect=async(prepared?:VoiceDevice)=>{
    if(call.current)return
    const controller=new AbortController()
    let device=prepared
    onConnection(true)
    setStatus('正在接通');setError('');setSeconds(0);setMuted(false)
    let ended=false,silent=false,waiting=false,finishing=false,recording=false,connected=false
    let audio:AudioContext|undefined,stream:MediaStream|undefined,socket:WebSocket|undefined
    let tick=0,timeout=0,seq=0,playAt=0,playing=false,buffering=false,partial='',frames=0,quiet=0,volume=0
    let pre:Int16Array[]=[]
    let noise=.003, reconnects=0, reconnectTimer=0
    let gain:GainNode|undefined
    const sources=new Set<AudioBufferSourceNode>()
    const send=(msg:string|ArrayBuffer)=>{if(socket?.readyState===WebSocket.OPEN)socket.send(msg)}
    const stop=()=>{
      if(gain)gain.gain.value=1
      seq=0;playing=buffering=false;playAt=0
      for(const source of sources){source.onended=null;source.stop();source.disconnect()}
      sources.clear()
    }
    const close=()=>{
      if(ended)return
      ended=true
      clearInterval(tick);clearTimeout(timeout);clearTimeout(reconnectTimer)
      stop();controller.abort();device?.release();socket?.close()
      if(partial&&!waiting)latest.current.draft(partial)
      call.current=undefined;onConnection(false)
      setStatus('');setSubtitle('')
    }
    const fail=(reason:string)=>{if(!ended){setError(reason);close()}}
    const guard=(ms:number)=>{clearTimeout(timeout);timeout=window.setTimeout(()=>fail('连接超时，可继续文字作答或重新接通。'),ms)}
    const mute=(value:boolean)=>{
      if(gain)gain.gain.value=1
      silent=value
      if(meter.current)meter.current.style.setProperty("--volume","0")
      stream?.getAudioTracks().forEach(t=>{t.enabled=!value})
      if(value&&(recording||finishing)){finishing=false;clearTimeout(timeout);muteAbort()}
      function muteAbort(){send('abort');recording=false;partial='';setSubtitle('')}
      pre=[];frames=quiet=volume=0;setMuted(value)
    }
    call.current={close,mute}
    const interrupt=()=>{
      if(!playing&&!buffering)return
      stop();send('stop');setStatus('正在听')
    }
    const play=()=>{
      stop();buffering=true;setStatus('准备播报');guard(20000);send('play')
    }
    const pack=(chunk:Int16Array)=>{
      if(ended||silent||!connected||waiting||finishing)return
      if(socket && socket.bufferedAmount>128000){fail('网络拥堵，已切回文字面试。');return}
      const rms=Math.sqrt(chunk.reduce((a,v)=>a+v*v,0)/chunk.length)/32768
      meter.current?.style.setProperty("--volume",String(Math.min(1,rms*12)))
      // Each mono PCM block represents 40 ms. Estimate the noise floor only between turns.
      if(!recording&&!playing&&rms<.035)noise=noise*.97+rms*.03
      const voiced=rms>Math.max(playing?.035:.009,Math.min(.045,noise*2.4))
      if(!recording){
        pre.push(chunk)
        if(pre.length>9)pre.shift()
        volume=voiced?volume+1:0
        if(volume<3)return
        if(playing&&gain)gain.gain.value=.2
        clearTimeout(timeout)
        recording=true;partial='';quiet=frames=0
        send('begin')
        pre.forEach(c=>send(c.buffer as ArrayBuffer))
        pre=[];setStatus('正在听')
      }else{
        send(chunk.buffer as ArrayBuffer)
        quiet=voiced?0:quiet+1
        frames++
        if(quiet>=pause||frames>=2700){
          recording=false;finishing=true;volume=0
          send('end');guard(14000);setStatus('正在识别')
        }
      }
    }
    const receive=async(data:string|ArrayBuffer)=>{
      if(ended||!audio)return
      if(typeof data!=='string'){
        if(!seq||new DataView(data).getUint32(0)!==seq)return
        clearTimeout(timeout)
        const pcm=new Int16Array(data,4)
        const buf=audio.createBuffer(1,pcm.length,24000)
        const out=buf.getChannelData(0)
        for(let i=0;i<pcm.length;i++)out[i]=pcm[i]/32768
        const source=audio.createBufferSource()
        source.buffer=buf;source.connect(gain!);sources.add(source)
        playing=true
        if(!recording)setStatus('面试官正在说话')
        playAt=Math.max(audio.currentTime+.025,playAt)
        source.start(playAt);playAt+=buf.duration
        source.onended=()=>{
          sources.delete(source);source.disconnect()
          if(!sources.size&&!buffering){playing=false;if(!recording&&!finishing)setStatus('正在听')}
        }
        return
      }
      const event=JSON.parse(data)
      if(event.event==='ready'){
        stream?.getAudioTracks().forEach(t=>{t.enabled=!silent})
        connected=true;const started=Date.now();if(!tick)tick=window.setInterval(()=>{const elapsed=Math.floor((Date.now()-started)/1000);setSeconds(elapsed);if(elapsed%20===0)send('ping')},1000);play()
      }else if(event.event==='playing'&&buffering){
        seq=event.seq
      }else if(event.event==='played'&&seq===event.seq){
        buffering=false
        if(!sources.size){playing=false;setStatus('正在听')}
      }else if((event.event==='partial'||event.event==='final')&&(recording||finishing)){
        const text=event.text.trim()
        const echo=(playing||audio.currentTime<playAt+.35)&&clean(latest.current.question).includes(clean(text))
        if(!echo&&clean(text).length>=2)interrupt()
        partial=echo?'':text;setSubtitle(partial)
        if(event.event!=='final')return
        recording=false;finishing=false;clearTimeout(timeout)
        if(gain)gain.gain.value=1
        if(!clean(partial)||silent){setStatus(playing?'面试官正在说话':'正在听');return}
        interrupt()
        if(partial.length>1800){fail('本次回答超过 1800 字，请在文字框精简后发送。');return}
        waiting=true;setStatus('面试官正在思考')
        const ok=await latest.current.onAnswer(partial).catch(()=>{latest.current.draft(partial);return false})
        if(ended)return
        if(!ok){partial='';close();return}
        waiting=false;partial='';setSubtitle('');play()
      }
    }
    try{
      device=prepared??await prepareVoice(controller.signal)
      if(ended||document.hidden){device.release();close();return}
      audio=device.audio
      stream=device.stream
      if(!stream.getAudioTracks().some(t=>t.readyState==='live'))throw Error('麦克风已断开，请重新接通。')
      stream.getAudioTracks().forEach(t=>{t.onended=()=>fail('麦克风已断开，可继续文字作答。')})
      gain=audio.createGain();gain.connect(audio.destination)
      const node=new AudioWorkletNode(audio,'voice-input')
      node.port.onmessage=e=>pack(e.data)
      audio.createMediaStreamSource(stream).connect(node)
      node.connect(audio.destination)
      const openChannel=()=>{
      if(ended)return
      const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/interviews/'+id+'/voice')
      socket=ws;ws.binaryType='arraybuffer';guard(15000)
      ws.onopen=()=>send(getToken())
      ws.onclose=event=>{
        if(ended)return
        const retry=connected&&!recording&&!finishing&&!waiting&&!partial&&event.code===1006&&reconnects<2
        connected=false
        if(!retry){fail('语音连接已断开，可继续文字作答或重新接通。');return}
        stop();clearTimeout(timeout);pre=[];volume=0;reconnects++
        setStatus('正在恢复连接')
        reconnectTimer=window.setTimeout(openChannel,1000*reconnects)
      }
      ws.onmessage=e=>{void receive(e.data).catch(()=>fail('音频暂不可用，已切回文字面试。'))}
      }
      openChannel()
    }catch(e){fail(e instanceof Error?e.message:'语音暂不可用，可继续文字作答。')}
  }
  const time=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')
  return <section className={'voice-call'+(status?' online':'')}>
    {!status?<><button type="button" className="secondary-button" disabled={disabled} onClick={()=>connect()}><Icon name="phone"/>接通语音</button>
      <PauseSelect pause={pause} onChange={setPause}/>
      <small>豆包处理语音，停顿后自动提交。本站不保存录音。</small></>:<>
      <div className="call-strip">
        <div className="voice-state">
          <div className={'voice-meter'+(muted?' muted-meter':'')} ref={meter} aria-hidden="true">
            {[8,15,22,30,18,26,15,9].map((v,i)=><i key={i} style={{height:v}}/>)}
          </div>
          <div><strong role="status">{muted?'已静音':status}</strong><span>{time} · 停顿 {pause*.04} 秒提交</span></div>
        </div>
        <div className="header-actions">
          <button className="secondary-button" disabled={status==='正在接通'} onClick={()=>call.current?.mute(!muted)}><Icon name="mic"/>{muted?'取消静音':'静音'}</button>
          <button className="primary-button hangup" onClick={()=>call.current?.close()}><Icon name="phone"/>挂断</button>
        </div>
      </div>
      <p className="caption" ref={caption}>{subtitle||(muted?'麦克风已静音，面试官仍可继续播报。':'可以随时插话。挂断后可继续文字作答。')}</p>
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
