import { useEffect, useRef } from "react";

export default function TurnstileWidget({ siteKey, onToken }) {
  const containerRef = useRef(null);
  const callbackRef = useRef(onToken);
  const widgetIdRef = useRef(null);

  useEffect(() => {
    callbackRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!siteKey || !containerRef.current) return undefined;
    let cancelled = false;
    let script = document.querySelector("script[data-cloudflare-turnstile]");
    let createdScript = false;

    const renderWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile || widgetIdRef.current !== null) return;
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: "light",
        callback: token => callbackRef.current?.(token),
        "expired-callback": () => callbackRef.current?.(""),
        "error-callback": () => callbackRef.current?.(""),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      if (!script) {
        script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.dataset.cloudflareTurnstile = "true";
        createdScript = true;
      }
      script.addEventListener("load", renderWidget);
      if (createdScript) document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      script?.removeEventListener("load", renderWidget);
      if (widgetIdRef.current !== null && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey]);

  if (!siteKey) return null;
  return <div ref={containerRef} className="quote-turnstile-widget" aria-label="Vérification de sécurité" />;
}
