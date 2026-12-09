"use client";
// Cámara que queda prendida leyendo códigos todo el tiempo (para dejar la tablet fija con la
// cámara frontal). Un mismo código no se vuelve a leer hasta que pasen unos segundos.
import { useEffect, useRef, useState } from "react";
import { crearDetector } from "./Escaner";

export type Lado = "user" | "environment";

export function CamaraContinua({ lado, alLeer }: { lado: Lado; alLeer: (codigo: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const callback = useRef(alLeer);
  useEffect(() => { callback.current = alLeer; });

  useEffect(() => {
    let activo = true;
    let flujo: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let ultimo = { codigo: "", cuando: 0 };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("sin-camara");
        flujo = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: lado }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (!activo || !video.current) return;
        setError("");
        video.current.srcObject = flujo;
        await video.current.play();
        const detector = await crearDetector();
        const buscar = async () => {
          if (!activo || !video.current) return;
          try {
            if (video.current.readyState >= 2) {
              const codigo = (await detector.detect(video.current))[0]?.rawValue?.trim();
              const ahora = Date.now();
              if (codigo && (codigo !== ultimo.codigo || ahora - ultimo.cuando > 4000)) {
                ultimo = { codigo, cuando: ahora };
                callback.current(codigo);
              } else if (codigo) {
                ultimo.cuando = ahora; // sigue frente a la cámara: no repetir
              }
            }
          } catch { /* cuadro ilegible: sigue */ }
          timer = setTimeout(buscar, 200);
        };
        buscar();
      } catch (e) {
        setError((e as Error).name === "NotAllowedError"
          ? "No diste permiso para usar la cámara. Habilitalo en el candado de la barra de direcciones."
          : "No se pudo abrir esta cámara. Probá con la otra, con el lector o escribiendo el código.");
      }
    })();
    return () => {
      activo = false;
      clearTimeout(timer);
      flujo?.getTracks().forEach((t) => t.stop());
    };
  }, [lado]);

  return (
    <div className="relative overflow-hidden rounded-2xl bg-black">
      {/* la frontal se ve como espejo, más fácil para acomodar el producto */}
      <video ref={video} playsInline muted className={`aspect-video w-full object-cover ${lado === "user" ? "-scale-x-100" : ""}`} />
      <div className="pointer-events-none absolute inset-x-[10%] top-1/2 h-1/3 -translate-y-1/2 rounded-xl border-4 border-white/80">
        <div className="absolute inset-x-3 top-1/2 h-0.5 animate-pulse bg-coral" />
      </div>
      {error && <p className="absolute inset-x-3 bottom-3 rounded-xl bg-red-600/90 p-2 text-center text-sm text-white">{error}</p>}
    </div>
  );
}
