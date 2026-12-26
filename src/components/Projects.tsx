import { useRef } from "react";
import type { PointerEvent } from "react";
import { projects } from "../data/projects";
import type { Project } from "../data/projects";

/** A stack of metal plates that fans out as the pointer crosses it. */
function Emblem({ project }: { project: Project }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: PointerEvent) => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--x", (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
    el.style.setProperty("--y", (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
  };
  const rest = () => {
    ref.current!.style.removeProperty("--x");
    ref.current!.style.removeProperty("--y");
  };
  return (
    <div ref={ref} className="emblem" onPointerMove={move} onPointerLeave={rest}>
      <div className="emblem-tilt">
        <i />
        <i />
        <i />
        <div className="emblem-face">
          {project.logo ? (
            <img src={`${import.meta.env.BASE_URL}${project.logo}`} alt={`${project.name} logo`} width={512} height={512} loading="lazy" />
          ) : (
            <span aria-hidden="true">{project.name.replace(/[^A-Z]/g, "")}</span>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Projects() {
  return (
    <section id="work" aria-label="Work">
      {projects.map((p) => (
        <article key={p.name} className={`plate tone-${p.tone}`}>
          <div className="plate-in">
            <div className="plate-text">
              <h2>{p.name}</h2>
              <p className="plate-kind">
                {p.kind}, {p.year}
              </p>
              <p>{p.description}</p>
              <dl>
                <div>
                  <dt>Status</dt>
                  <dd>{p.status}</dd>
                </div>
                <div>
                  <dt>My part</dt>
                  <dd>{p.role}</dd>
                </div>
                <div>
                  <dt>Built with</dt>
                  <dd>{p.stack.join(", ")}</dd>
                </div>
              </dl>
              {p.link && (
                <a className="btn btn-line" href={p.link}>
                  Visit {p.name}
                </a>
              )}
            </div>
            <Emblem project={p} />
          </div>
        </article>
      ))}
    </section>
  );
}
