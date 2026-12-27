# Nyi Wai: portfolio

React 19, Vite, TypeScript, Tailwind CSS v4 and Three.js.

## Run

```bash
npm install
npm run dev
```

`npm run build` writes the static site to `dist/`. Vercel builds it with its default Vite settings.

## Change things

| What | Where |
| --- | --- |
| Projects, skills, email, links | `src/data/projects.ts` |
| Project logos | put a square image in `public/`, then set `logo: "file.webp"` on the project |
| Colours | the variables at the top of `src/index.css` |
| 3D figure: materials, cables, eyes | `src/three/figure.ts` |
| Camera, scroll and pointer motion | `src/three/stage.ts` |
| Glass cases for the app icons | `src/three/vitrine.ts` |
| AI section: brain and processor | `src/three/brain.ts` |
| Figure geometry and face textures | `public/figure/` |
| Still picture shown before the 3D loads | `public/nyi-wai-3d.webp` |

AI tools listed under `ai` in `src/data/projects.ts` show in crimson as "learning now". Move one to `items` once you use it in real work.

Visitors who ask for reduced motion get a still version, and the still picture stays if WebGL is missing.
