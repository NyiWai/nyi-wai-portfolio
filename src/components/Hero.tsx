import { useEffect, useRef, useState } from "react";

const PHOTO = `${import.meta.env.BASE_URL}nyi-wai.webp`;

export default function Hero() {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [helm, setHelm] = useState(false);
  const helmRef = useRef(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    helmRef.current = helm;
  }, [helm]);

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
    // Three.js loads after the first paint; the plain photo stays if WebGL is missing
    import("../three/stage")
      .then(({ heroStage }) => {
        if (gone || !canvas.current) return;
        stop = heroStage(canvas.current, {
          photo: PHOTO,
          progress,
          helmOn: () => helmRef.current,
          onReady: () => setReady(true),
        });
      })
      .catch((e) => console.warn("3D scene unavailable, showing the photo instead.", e));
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
        <img className="hero-photo" src={PHOTO} alt="Portrait of Nyi Wai at his desk" width={884} height={1000} />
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
          className="btn btn-line hero-helm"
          disabled={!ready}
          aria-pressed={helm}
          onClick={() => setHelm((v) => !v)}
        >
          {helm ? "Open the helm" : "Close the helm"}
        </button>
        <div className="hero-dusk" aria-hidden="true" />
      </div>
    </section>
  );
}
