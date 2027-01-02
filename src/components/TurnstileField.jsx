import {useEffect,useRef,useState} from "react";
import "./TurnstileField.css";

const SITE_KEY=String(import.meta.env.VITE_TURNSTILE_SITE_KEY||"").trim();
const SCRIPT_URL="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const SCRIPT_ID="mdc-turnstile-api-script";

export default function TurnstileField({onToken,resetRef,language="fr"}){
  const element=useRef(null),widget=useRef(null),callback=useRef(onToken);
  const [warning,setWarning]=useState(false);
  useEffect(()=>{callback.current=onToken;},[onToken]);
  useEffect(()=>{
    if(!SITE_KEY||!element.current)return;
    let active=true;
    const render=()=>{
      if(!active||!element.current||!window.turnstile||widget.current!==null)return;
      try{
        widget.current=window.turnstile.render(element.current,{
          sitekey:SITE_KEY,
          theme:"light",
          action:"quote_request",
          appearance:"interaction-only",
          callback:token=>{callback.current?.(token);setWarning(false);},
          "expired-callback":()=>callback.current?.(""),
          "error-callback":()=>{callback.current?.("");setWarning(true);},
          "timeout-callback":()=>{callback.current?.("");setWarning(true);}
        });
      }catch{setWarning(true);}
    };
    let script=document.getElementById(SCRIPT_ID);
    if(!script){
      script=document.createElement("script");
      script.id=SCRIPT_ID;
      script.src=SCRIPT_URL;
      script.async=true;
      script.defer=true;
      document.head.appendChild(script);
    }
    const scriptError=()=>{if(active)setWarning(true);};
    script.addEventListener("load",render);
    script.addEventListener("error",scriptError);
    // A previous form may already have loaded the shared Turnstile script.
    if(window.turnstile)render();
    let attempts=0;
    const check=window.setInterval(()=>{
      if(!active)return window.clearInterval(check);
      if(window.turnstile){window.clearInterval(check);render();}
      else if(++attempts>=75){window.clearInterval(check);setWarning(true);}
    },200);
    if(resetRef)resetRef.current=()=>{
      callback.current?.("");
      if(widget.current!==null&&window.turnstile){
        try{window.turnstile.reset(widget.current);}catch{setWarning(true);}
      }
    };
    return()=>{
      active=false;window.clearInterval(check);
      script.removeEventListener("load",render);
      script.removeEventListener("error",scriptError);
      if(resetRef)resetRef.current=null;
      if(widget.current!==null&&window.turnstile){
        try{window.turnstile.remove(widget.current);}catch{}
      }
      widget.current=null;
    };
  },[resetRef]);
  if(!SITE_KEY)return null;
  return <div className="mdc-turnstile-wrap" aria-label="Protection anti-robots">
    <div ref={element}/>
    {warning&&<small role="status">{language==="ar"?"تعذر إكمال التحقق الآلي؛ يمكنك إعادة المحاولة.":"La vérification anti-robots n'a pas abouti. Vous pouvez réessayer."}</small>}
  </div>;
}
