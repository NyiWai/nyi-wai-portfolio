import { stack } from "../data/projects";

export default function Stack() {
  return (
    <section id="stack" className="stack">
      <div className="wrap">
        <h2>What I build with</h2>
        <p className="stack-note">
          In <span className="is-ai">crimson</span>: the AI tools I&apos;m learning now.
        </p>
        <dl>
          {stack.map((g) => (
            <div key={g.group}>
              <dt>{g.group}</dt>
              <dd>
                {g.items.map((i) => (
                  <span key={i}>{i}</span>
                ))}
                {g.ai?.map((i) => (
                  <span key={i} className="is-ai">
                    {i}
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
