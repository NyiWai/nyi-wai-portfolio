import { useEffect, useRef, useState } from "react";

export default function NextAI() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        import("../three/stage")
          .then(({ helmStage }) => {
            if (!gone && canvas.current) stop = helmStage(canvas.current, () => openRef.current);
          })
          .catch(() => {});
      },
      { rootMargin: "20%" },
    );
    near.observe(canvas.current!);
    return () => {
      gone = true;
      near.disconnect();
      stop?.();
    };
  }, []);

  return (
    <section id="ai" className="next">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="next-copy">
        <h2>Next: AI</h2>
        <p>
          Web and mobile are where I work today. AI is where I&apos;m heading. This helm only follows your pointer; what
          I build next should understand what you need.
        </p>
        <button type="button" className="btn btn-line" aria-pressed={open} onClick={() => setOpen((v) => !v)}>
          {open ? "Put it back together" : "Take it apart"}
        </button>
      </div>
    </section>
  );
}
