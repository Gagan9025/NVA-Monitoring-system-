# NVA-Monitoring system

Process Compliance, Ergonomics, Hand-Movement Capture, VA / NVAR / NVA Cycle Time Segregation & PDF Audit Suite.

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
npm run preview
```

## Deploy & Update on Vercel

### Option 1: Automatic GitHub Deployments (Recommended)
1. Push any updates to the `main` branch of `https://github.com/Gagan9025/NVA-monetering-system-.git`.
2. In the [Vercel Dashboard](https://vercel.com/new), import the repository (`Gagan9025/NVA-monetering-system-`).
3. Vercel automatically detects `vercel.json` (`framework: vite`, `buildCommand: npm run build`, `outputDirectory: dist`).
4. Every future `git push` to `main` automatically rebuilds and updates the live Vercel URL.

### Option 2: Deploy Directly via Vercel CLI
```bash
vercel login
vercel --prod
```
