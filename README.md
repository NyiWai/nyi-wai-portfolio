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
| Portrait | `public/nyi-wai.webp` (884 x 1000, transparent background) |
| Colours | the variables at the top of `src/index.css` |
| Armour shapes and materials | `src/three/armour.ts` |
| Camera, scroll and pointer motion | `src/three/stage.ts` |

If you use a different portrait, adjust the helm position (`EYE` and `helm.group.position`) in `src/three/stage.ts`.

Visitors who ask for reduced motion get a still version, and the plain photo stays if WebGL is missing.
