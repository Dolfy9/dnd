import {memo,useContext,useEffect,useMemo,useRef} from "react";
import {CameraContext,type CameraView} from "./MapCamera";
import {fxCanvasSize,fxEnabled,fxPose,fxVisible,type FxSprite} from "../model/animatedFx";

const images=new Map<string,Promise<HTMLImageElement>>();
function loadImage(src:string){
  let pending=images.get(src);
  if(!pending){pending=new Promise<HTMLImageElement>((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error("FX artwork unavailable"));im.src=src;});images.set(src,pending);if(images.size>128)images.delete(images.keys().next().value!);pending.catch(()=>images.delete(src));}
  return pending;
}
function glowSprite(color:string){
  if(!/^#[\da-f]{6}$/i.test(color))color="#e7bd77";
  const canvas=document.createElement("canvas");canvas.width=canvas.height=128;
  const c=canvas.getContext("2d");if(!c)return canvas;
  const gradient=c.createRadialGradient(64,64,0,64,64,64);gradient.addColorStop(0,color);gradient.addColorStop(.25,color+"80");gradient.addColorStop(1,color+"00");c.fillStyle=gradient;c.fillRect(0,0,128,128);return canvas;
}
export const AnimatedFxCanvas=memo(function AnimatedFxCanvas({effects,view,px=24}:{effects:FxSprite[];view:CameraView;px?:number}){
  const ref=useRef<HTMLCanvasElement>(null),camera=useContext(CameraContext),latest=useRef(view);latest.current=view;
  const transitions=useRef(new Map<string,{from:number;to:number;start:number}>());
  const signature=useMemo(()=>JSON.stringify(effects),[effects]);
  useEffect(()=>{
    const canvas=ref.current,root=canvas?.parentElement;if(!canvas||!root)return;
    const c=canvas.getContext("2d");if(!c)return;
    const motion=matchMedia("(prefers-reduced-motion: reduce)"),art=new Map<string,CanvasImageSource>(),glows=new Map<string,HTMLCanvasElement>();
    let frame=0,last=-Infinity,width=0,height=0,density=1,disposed=false,clock=0,previous:number|null=null,running=false;
    const enabled=()=>effects.length>0&&fxEnabled(document.hidden,motion.matches,localStorage.getItem("montelien-map-animations")!=="off");
    const now=performance.now(),ids=new Set(effects.map(f=>f.id));
    transitions.current.forEach((_,id)=>{if(!ids.has(id))transitions.current.delete(id);});
    for(const f of effects){const old=transitions.current.get(f.id),target=f.on?1:0;
      const alpha=old?old.from+(old.to-old.from)*Math.min(1,(now-old.start)/450):target;
      transitions.current.set(f.id,{from:alpha,to:target,start:now});
    }
    const resize=()=>{width=root.clientWidth;height=root.clientHeight;const size=fxCanvasSize(width,height,devicePixelRatio);density=size.density;
      if(canvas.width!==size.width||canvas.height!==size.height){canvas.width=size.width;canvas.height=size.height;}last=-Infinity;};
    const visible=()=>{const v=camera?.current() || latest.current;return effects.filter(f=>fxVisible(f,v,px,width,height));};
    const requested=new Set<string>();
    const request=(f:FxSprite)=>{
      if(art.has(f.id)||requested.has(f.id))return;requested.add(f.id);
      if(f.mask){
        Promise.all([loadImage(f.src),loadImage(f.mask)]).then(([texture,mask])=>{
          if(disposed)return;
          const frames:HTMLCanvasElement[]=[];
          const wave=document.createElement("canvas");wave.width=wave.height=96;const waveContext=wave.getContext("2d");if(!waveContext)return;waveContext.drawImage(texture,0,0,96,96);
          for(let i=0;i<8;i++){
            const tile=document.createElement("canvas");tile.width=f.w;tile.height=f.h;const ctx=tile.getContext("2d");if(!ctx)continue;
            const pattern=ctx.createPattern(wave,"repeat");if(!pattern)continue;ctx.fillStyle=pattern;ctx.globalAlpha=.32;ctx.save();ctx.translate(i*12,i*12);ctx.fillRect(-96,-96,f.w+192,f.h+192);ctx.restore();
            ctx.globalAlpha=1;ctx.save();ctx.translate(-f.x+f.w/2,-f.y+f.h/2);
            for(const l of f.reflections||[]){
              if(Math.abs(l.x-f.x)>l.radius+f.w/2||Math.abs(l.y-f.y)>l.radius+f.h/2)continue;
              ctx.save();
              if(l.clip?.length){ctx.beginPath();l.clip.forEach(([x,y],j)=>j?ctx.lineTo(x*24,y*24):ctx.moveTo(x*24,y*24));ctx.closePath();ctx.clip();}
              ctx.strokeStyle=l.color;ctx.lineCap="round";
              for(let ring=0;ring<3;ring++){
                const phase=(i/8+ring/3)%1,r=9+phase*36;
                ctx.globalAlpha=l.opacity*(1-phase)*.28;ctx.lineWidth=.8;
                ctx.beginPath();ctx.ellipse(l.x,l.y,r,r*.42,0,0,Math.PI*2);ctx.stroke();
              }
              for(let j=-12;j<=12;j++){
                const yy=(j/16+Math.sin(j*9.1)*.026)*l.radius,t=i*Math.PI/4+j*1.7,span=l.radius*.38*Math.pow(Math.max(0,1-Math.abs(j)/13),1.6)*(.7+.3*Math.sin(j*12.3))*(1+.2*Math.sin(t));
                ctx.lineWidth=1.1+(1+Math.sin(t*2))*.7;
                const xx=l.x+Math.sin(t)*span*.3+Math.sin(j*6.9)*l.radius*.09;
                for(let segment=0;segment<5;segment++){
                  const shimmer=.4+.6*(1+Math.sin(t+segment*2))/2;
                  ctx.globalAlpha=Math.min(.95,l.opacity*2.2*Math.pow(1-Math.abs(j)/13,1.5))*shimmer;
                  const start=xx-span+span*2*segment/5,gap=.25+.3*(1+Math.sin(j*3+segment))/2;
                  ctx.beginPath();ctx.moveTo(start,l.y+yy);ctx.lineTo(start+span*2/5*(1-gap),l.y+yy+Math.sin(t)*.6);ctx.stroke();
                }
              }
              ctx.restore();
            }
            ctx.restore();ctx.globalAlpha=1;ctx.globalCompositeOperation="destination-in";ctx.drawImage(mask,0,0,f.w,f.h);frames.push(tile);
          }
          waterFrames.set(f.id,frames);
          if(waterFrames.size>16){const id=waterFrames.keys().next().value!;waterFrames.delete(id);requested.delete(id);}
          if(!enabled()&&!document.hidden)draw(performance.now(),true);
        }).catch(()=>{});
      }else if(f.src)loadImage(f.src).then(image=>{if(!disposed){art.set(f.id,image);if(!enabled()&&!document.hidden)draw(performance.now(),true);}}).catch(()=>{});
    };
    const waterFrames=new Map<string,HTMLCanvasElement[]>();
    const draw=(time:number,once=false,reproject=false)=>{
      if(!once&&!reproject)frame=0;if(disposed||!enabled()&&!once){running=false;return;}
      if(!once&&!reproject)frame=requestAnimationFrame(t=>draw(t));
      if(!once&&!reproject&&time-last<1000/30-1)return;
      if(!reproject){last=time;if(previous!==null)clock+=Math.min(100,time-previous)/1000;previous=time;}
      const v=camera?.current() || latest.current,scale=v.k*px/24;
      c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,canvas.width,canvas.height);c.setTransform(density*scale,0,0,density*scale,density*v.x,density*v.y);
      const candidates=visible();let waters=0;
      for(const f of candidates){
        if(f.kind==="water"&&waters++>=16)continue;
        request(f);
        const transition=transitions.current.get(f.id)!,progress=once?1:Math.min(1,(time-transition.start)/450),alpha=transition.from+(transition.to-transition.from)*progress;
        if(alpha<=0)continue;
        const pose=fxPose(f,once?0:clock),image=f.mask?waterFrames.get(f.id)?.[once?0:Math.floor(clock*8)%8]:art.get(f.id);
        c.save();
        if(f.clip?.length){c.beginPath();f.clip.forEach(([x,y],i)=>i?c.lineTo(x*24,y*24):c.moveTo(x*24,y*24));c.closePath();c.clip();}
        c.translate(f.x+pose.dx,f.y);c.rotate(pose.rotation);c.scale(pose.scale*(f.flip?-1:1),pose.scale);
        if(f.localClip?.length){c.beginPath();f.localClip.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.clip();}
        if(f.color){let glow=glows.get(f.color);if(!glow){glow=glowSprite(f.color);glows.set(f.color,glow);}const spread=f.kind==="light"?1:1.6;c.globalCompositeOperation="lighter";c.globalAlpha=f.opacity*alpha*(f.kind==="light" ? .035 : .12)*pose.opacity;c.drawImage(glow,-f.w*spread/2,-f.h*spread/2,f.w*spread,f.h*spread);}
        if(image){
          const im=image as HTMLImageElement,ratio=im.naturalWidth&&im.naturalHeight?Math.min(f.w/im.naturalWidth,f.h/im.naturalHeight):1;
          const w=im.naturalWidth?im.naturalWidth*ratio:f.w,h=im.naturalHeight?im.naturalHeight*ratio:f.h;
          c.globalCompositeOperation=f.mask?"screen":f.blend || "source-over";c.globalAlpha=f.opacity*alpha*(f.mask ? .7 : pose.opacity);c.drawImage(image,-w/2,-h/2,w,h);
        }
        c.restore();
      }
      canvas.dataset.fxDraws=String(Number(canvas.dataset.fxDraws || 0)+1);canvas.dataset.fxVisible=String(candidates.length);
    };
    const sync=()=>{if(enabled()){if(!running){running=true;previous=null;last=-Infinity;frame=requestAnimationFrame(t=>draw(t));}}else{cancelAnimationFrame(frame);frame=0;running=false;previous=null;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,canvas.width,canvas.height);if(!document.hidden)draw(performance.now(),true);}canvas.dataset.fxRunning=String(running);};
    resize();const observer=new ResizeObserver(()=>{resize();sync();});observer.observe(root);
    const unsubscribe=camera?.subscribe(()=>{if(running)draw(performance.now(),false,true);else sync();});
    document.addEventListener("visibilitychange",sync);motion.addEventListener("change",sync);window.addEventListener("map-animations",sync);window.addEventListener("storage",sync);window.addEventListener("resize",resize);sync();
    return()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();unsubscribe?.();document.removeEventListener("visibilitychange",sync);motion.removeEventListener("change",sync);window.removeEventListener("map-animations",sync);window.removeEventListener("storage",sync);window.removeEventListener("resize",resize);};
  },[signature,camera,px]);
  return <canvas ref={ref} data-animated-fx-canvas aria-hidden="true" style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none",contain:"strict"}}/>;
});
