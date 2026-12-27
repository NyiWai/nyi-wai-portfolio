import { projects } from "../data/projects";
import Vitrine from "./Vitrine";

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
            <Vitrine project={p} />
          </div>
        </article>
      ))}
    </section>
  );
}
