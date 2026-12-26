import { useEffect, useState } from "react";

const links = [
  { href: "#about", label: "About" },
  { href: "#work", label: "Work" },
  { href: "#ai", label: "AI" },
  { href: "#contact", label: "Contact" },
];

export default function Header() {
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const about = document.getElementById("about");
    const check = () => setSolid(!!about && about.getBoundingClientRect().top < 80);
    check();
    addEventListener("scroll", check, { passive: true });
    return () => removeEventListener("scroll", check);
  }, []);
  return (
    <header className={`site-header ${solid ? "is-solid" : ""}`}>
      <a href="#top" className="font-bold">
        Nyi Wai
      </a>
      <nav aria-label="Main">
        {links.map((l) => (
          <a key={l.href} href={l.href}>
            {l.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
