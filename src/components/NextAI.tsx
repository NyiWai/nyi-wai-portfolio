import { useEffect, useRef, useState } from "react";

export default function NextAI() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  const onRef = useRef(false);

  useEffect(() => {
    onRef.current = on;
  }, [on]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        import("../three/stage")
          .then(({ machineStage }) => machineStage(canvas.current!, () => onRef.current))
          .then((dispose) => {
            if (gone) dispose();
            else stop = dispose;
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
          Web and mobile are where I work today. AI is where I&apos;m heading. This machine only follows your pointer;
          what I build next should understand what you need.
        </p>
        <button type="button" className="btn btn-line" aria-pressed={on} onClick={() => setOn((v) => !v)}>
          {on ? "Power down" : "Power up"}
        </button>
      </div>
    </section>
  );
}
