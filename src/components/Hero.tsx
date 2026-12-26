import { useEffect, useRef, useState } from "react";

const POSTER = `${import.meta.env.BASE_URL}nyi-wai-3d.webp`;

export default function Hero() {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [machine, setMachine] = useState(false);
  const machineRef = useRef(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    machineRef.current = machine;
  }, [machine]);

  useEffect(() => {
    const el = section.current!;
    const progress = () => {
      const r = el.getBoundingClientRect();
      return Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight)));
    };
    const paint = () => {
      const p = progress();
      el.style.setProperty("--p", p.toFixed(4));
      el.toggleAttribute("data-moving", p > 0.17);
    };
    paint();
    addEventListener("scroll", paint, { passive: true });

    let stop: (() => void) | undefined;
    let gone = false;
    // Three.js loads after the first paint; a still picture holds the place until then, or if WebGL is missing
    import("../three/stage")
      .then(({ heroStage }) =>
        heroStage(canvas.current!, {
          progress,
          machine: () => machineRef.current,
          onReady: () => setReady(true),
        }),
      )
      .then((dispose) => {
        if (gone) dispose();
        else stop = dispose;
      })
      .catch((e) => console.warn("3D scene unavailable, showing the picture instead.", e));
    return () => {
      gone = true;
      removeEventListener("scroll", paint);
      stop?.();
    };
  }, []);

  return (
    <section id="top" ref={section} className={`hero ${ready ? "is-ready" : ""}`}>
      <div className="hero-stage">
        <h1 aria-label="Nyi Wai">
          <span aria-hidden="true">Nyi</span> <span aria-hidden="true">Wai</span>
        </h1>
        <img className="hero-photo" src={POSTER} alt="3D cartoon portrait of Nyi Wai" width={1400} height={1400} />
        <canvas ref={canvas} aria-hidden="true" />
        <div className="hero-copy">
          <p>
            Software engineer and entrepreneur. I design and build software end to end, for clients and for my own
            products.
          </p>
          <a href="#work" className="btn btn-solid">
            See my work
          </a>
        </div>
        <button
          type="button"
          className="btn btn-line hero-switch"
          disabled={!ready}
          aria-pressed={machine}
          onClick={() => setMachine((v) => !v)}
        >
          {machine ? "Back to human" : "Switch to machine"}
        </button>
        <div className="hero-dusk" aria-hidden="true" />
      </div>
    </section>
  );
}
