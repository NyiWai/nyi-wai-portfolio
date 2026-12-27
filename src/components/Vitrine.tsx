import { useEffect, useRef, useState } from "react";
import type { Project } from "../data/projects";

/** The app icon on a velvet cushion, inside a glass museum case. */
export default function Vitrine({ project }: { project: Project }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const logo = project.logo && `${import.meta.env.BASE_URL}${project.logo}`;
  const initials = project.name.replace(/[^A-Z]/g, "");

  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        import("../three/vitrine")
          .then(({ exhibit }) => exhibit(canvas.current!, { logo, name: project.name, initials, tone: project.tone }))
          .then((dispose) => {
            if (gone) dispose();
            else {
              stop = dispose;
              setReady(true);
            }
          })
          .catch(() => {}); // the flat icon stays
      },
      { rootMargin: "60%" },
    );
    near.observe(canvas.current!);
    return () => {
      gone = true;
      near.disconnect();
      stop?.();
    };
  }, [logo, initials, project.name, project.tone]);

  return (
    <div className={`vitrine ${ready ? "is-ready" : ""}`}>
      <div className="vitrine-flat">
        {logo ? (
          <img src={logo} alt={`${project.name} logo`} width={512} height={512} loading="lazy" />
        ) : (
          <span aria-hidden="true">{initials}</span>
        )}
      </div>
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
}
