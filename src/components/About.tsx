const services = [
  { title: "Full-stack development", detail: "Complete web apps, from the data model and API to the interface on top." },
  { title: "Mobile applications", detail: "Cross-platform apps that stay close to native speed and feel." },
  { title: "System architecture", detail: "Systems planned to grow with the product, without a rewrite." },
];

export default function About() {
  return (
    <section id="about" className="about">
      <h2 className="widen wrap">
        <span>I build it all</span>
        <span>the way through</span>
      </h2>
      <div className="wrap about-body">
        <p>
          Architecture, backend, interface: I like to own a product from the first decision to the last pixel. I care
          as much about how a system holds up under real use as how it looks on day one. Alongside client work I build my
          own products, turning ideas I can&apos;t let go of into shipped software.
        </p>
        <dl>
          {services.map((s) => (
            <div key={s.title}>
              <dt>{s.title}</dt>
              <dd>{s.detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
