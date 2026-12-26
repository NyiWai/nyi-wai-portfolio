import { EMAIL, GITHUB, LINKEDIN } from "../data/projects";

export default function Contact() {
  return (
    <footer id="contact" className="contact">
      <h2 className="widen wrap">
        <span>Let&apos;s build it</span>
      </h2>
      <div className="wrap contact-body">
        <p>
          I&apos;m open to freelance work, collaborations and conversations about ideas worth building. Send a note, I
          read every one.
        </p>
        <a className="contact-mail" href={`mailto:${EMAIL}`}>
          {EMAIL}
        </a>
        <div className="contact-end">
          <a href={GITHUB}>GitHub</a>
          <a href={LINKEDIN}>LinkedIn</a>
          <a href="#top">Back to top</a>
          <span>© {new Date().getFullYear()} Nyi Wai</span>
        </div>
      </div>
    </footer>
  );
}
