export type Status = "In development" | "Launching soon" | "Live" | "Shipped";
export type Tone = "steel" | "crimson" | "iron" | "wine" | "black";

export interface Project {
  name: string;
  /** image filename in /public; without one, the plate shows the first letters */
  logo?: string;
  kind: string;
  year: string;
  status: Status;
  role: string;
  description: string;
  stack: string[];
  link?: string;
  tone: Tone;
}

// Add a project by adding an entry here. The page builds itself from this list.
export const projects: Project[] = [
  {
    name: "FocusFlow",
    logo: "focusflow.webp",
    kind: "Productivity app",
    year: "2026",
    status: "Launching soon",
    role: "Full-stack development",
    description:
      "Focus sessions, tasks, habits and a daily plan in one place, designed to clear your head before you start.",
    stack: ["React Native", "TypeScript", "PostgreSQL"],
    tone: "steel",
  },
  {
    name: "CareHour",
    logo: "carehour.webp",
    kind: "Medication and care app",
    year: "2026",
    status: "In development",
    role: "Full-stack development",
    description:
      "An Android app that reminds people to take the right medicine at the right hour, and keeps their care organised around it.",
    stack: ["React Native", "Expo", "Android"],
    tone: "crimson",
  },
  {
    name: "EffStudy",
    kind: "Student companion app",
    year: "2026",
    status: "In development",
    role: "Mobile development",
    description:
      "A study companion for university students. It began as my final term project and is being built for real students to use.",
    stack: ["React Native", "Expo", "TypeScript", "Firebase"],
    tone: "iron",
  },
  {
    name: "PU Myanmar",
    logo: "pu-myanmar.webp",
    kind: "Community website",
    year: "2025",
    status: "Launching soon",
    role: "Full-stack development",
    description:
      "A guide in English and Burmese for Myanmar students coming to President University in Indonesia: study advice, campus information and how to settle in.",
    stack: ["React", "Django", "Tailwind CSS", "PostgreSQL", "Docker"],
    tone: "wine",
  },
  {
    name: "NeTeN",
    logo: "neten.webp",
    kind: "NFC networking app",
    year: "2025",
    status: "Shipped",
    role: "Mobile development",
    description:
      "Tap two phones to swap contact details, and share only the social accounts you choose. No paper cards, no oversharing.",
    stack: ["React Native", "TypeScript"],
    tone: "black",
  },
];

interface Skill {
  group: string;
  items: string[];
  /** AI tools being learned now; shown in crimson. Move one to `items` once you use it in real work. */
  ai?: string[];
}

export const stack: Skill[] = [
  { group: "Languages", items: ["Python", "TypeScript", "JavaScript", "C++", "C", "PHP", "Java"], ai: ["SQL", "CUDA"] },
  {
    group: "Frameworks",
    items: ["React", "Next.js", "Node.js", "Django", "React Native", "Laravel"],
    ai: ["PyTorch", "scikit-learn", "Hugging Face", "LangChain", "FastAPI"],
  },
  { group: "Data", items: ["PostgreSQL", "MySQL", "Supabase", "Firebase"], ai: ["pgvector"] },
  { group: "Infrastructure", items: ["Docker", "AWS", "Linux"], ai: ["Ollama", "MLflow", "Amazon SageMaker"] },
  { group: "Design", items: ["Illustrator", "Figma", "Blender", "Canva"] },
];

export const EMAIL = "nyiwaiph29@gmail.com";
export const GITHUB = "https://github.com/NyiWai";
export const LINKEDIN = "https://www.linkedin.com/in/nyi-wai-phyo-0040a7309/";
