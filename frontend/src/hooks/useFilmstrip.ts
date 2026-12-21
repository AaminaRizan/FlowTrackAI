import {useEffect,useState} from 'react'
export function useFilmstrip(url:string|null,duration:number){
  const [state,setState]=useState<{url:string|null;thumbs:string[]}>({url:null,thumbs:[]})
  useEffect(()=>{
    if(!url||!Number.isFinite(duration)||duration<=0)return
    let stopped=false
    const video=document.createElement('video')
    video.muted=true
    video.preload='auto'
    video.playsInline=true
    video.style.cssText='position:fixed;left:-10000px;top:0;width:1px;height:1px;pointer-events:none;opacity:0'
    video.setAttribute('aria-hidden','true')
    document.body.appendChild(video)
    const canvas=document.createElement('canvas')
    canvas.width=144;canvas.height=81
    const ctx=canvas.getContext('2d')
    const output:string[]=[]
    let index=0
    let timer:number|undefined
    const fail=()=>{if(!stopped){setState({url,thumbs:[...output]});stopped=true;video.removeAttribute('src');video.load();video.remove()}}
    function next(){
      if(stopped)return
      if(index>=16){setState({url,thumbs:[...output]});stopped=true;video.removeAttribute('src');video.load();video.remove();return}
      video.currentTime=Math.min(duration-.005,(index+.5)*duration/16)
      timer=window.setTimeout(fail,8000)
    }
    video.onloadeddata=()=>{window.clearTimeout(timer);video.onloadeddata=null;next()}
    video.onseeked=()=>{
      window.clearTimeout(timer)
      if(stopped||!ctx)return
      try{
        ctx.fillStyle='#0b1015';ctx.fillRect(0,0,144,81)
        const scale=Math.min(144/video.videoWidth,81/video.videoHeight)
        const w=video.videoWidth*scale,h=video.videoHeight*scale
        ctx.drawImage(video,(144-w)/2,(81-h)/2,w,h)
        output.push(canvas.toDataURL('image/jpeg',.72))
        setState({url,thumbs:[...output]})
        index++
        next()
      }catch{fail()}
    }
    video.onerror=fail
    video.src=url
    video.load()
    timer=window.setTimeout(fail,8000)
    return()=>{stopped=true;window.clearTimeout(timer);video.onloadeddata=null;video.onseeked=null;video.onerror=null;video.removeAttribute('src');video.load();video.remove()}
  },[url,duration])
  return state.url===url?state.thumbs:[]
}
