# Deploying Friendslop 3D

This application consists of two main parts that need to be deployed:

1. **A Cloudflare Worker** handles WebRTC signaling. Peers exchange game state, chat and voice directly.
2. **Vite and React** build the static 3D game client.

## Step 1: Deploy the Signaling Worker

The [signaling service](signaling/index.ts) is a Cloudflare Worker. Each game room gets its own Durable Object, which relays y-webrtc signaling messages between the players in that room. It uses WebSocket hibernation, so idle rooms are not billed for duration. You need a Cloudflare account; the free Workers plan covers this.

1. Open a terminal at the project root, run `nvm use` to switch to Node 26, then run `npm ci`.
2. Log in to Cloudflare:
   ```bash
   npx wrangler login
   ```
3. Deploy the Worker:
   ```bash
   npm run deploy:signaling
   ```
   The first deploy also creates the `SignalingRoom` Durable Object class from the migration in [wrangler.jsonc](wrangler.jsonc).
4. Wrangler prints the production URL, for example `https://friendslop-signaling.<your-subdomain>.workers.dev`. Save the hostname for the next step.

Redeploy with `npm run deploy:signaling` whenever [signaling/index.ts](signaling/index.ts) changes. Never edit or remove an existing entry in `migrations`; add a new tagged entry instead.

## Step 2: Update the Frontend Configuration

Now that your backend is live, you need to tell the frontend where to connect when running in production.

1. Create a `.env` file in the root of your project.
2. Add the Worker hostname from Step 1 to the `.env` file, without a scheme:
   ```env
   VITE_SIGNALING_HOST=friendslop-signaling.<your-subdomain>.workers.dev
   ```
3. When deploying the frontend to a hosting provider in the next step, ensure you add `VITE_SIGNALING_HOST` to their Environment Variables section (e.g. in Vercel or Netlify site settings).

## Step 3: Deploy the Frontend

Because the frontend is a static Vite application, you can deploy it to any static hosting provider like Vercel, Netlify, GitHub Pages, or Cloudflare Pages.

### General Settings for Any Host

- Run `npm run validate` and `npm run build` with Node 26.
- Publish the contents of `dist/`.
- For GitHub Pages, set the repository variable `VITE_SIGNALING_HOST` to the hostname without a scheme. The [deployment workflow](.github/workflows/deploy.yml) builds with `--base=/friendslop-app/` on pushes to main.

### Option A: Deploying to Vercel (Recommended)

1. Install the Vercel CLI: `npm i -g vercel` (or deploy via the Vercel website by connecting your GitHub repo).
2. Run the `vercel` command in your project root.
3. Follow the prompts to set up and deploy the project. Accept the default settings for Vite (build command: `npm run build`, output dir: `dist`).
4. Once finished, run `vercel --prod` to deploy to production.

### Option B: Deploying to Netlify

1. Connect your GitHub repository to Netlify via their web dashboard.
2. Set the build command to `npm run build` and output directory to `dist`.
3. Click "Deploy Site".
4. (Optional) If you have routing issues, you may need a `_redirects` file in your `public` folder with `/* /index.html 200`.

### Option C: Deploying to Cloudflare Pages

1. Connect your GitHub repository to Cloudflare Pages via their dashboard.
2. Select "React (Vite)" as the framework preset.
3. The build command will automatically be `npm run build` and the output directory `dist`.
4. Click "Save and Deploy".

### Updates and offline play

The build writes `sw.js`, a [service worker](serviceWorker/sw.ts) that lists the game files and their hashes. The game starts saving a complete offline copy after its first frame or when the installed app opens. An update verifies reused assets and downloads missing or changed ones. An interrupted install leaves the active release in place.

The lobby can activate an update when no tab is playing or benchmarking. A join waits for any activation already in progress. On browsers without Web Locks, close all tabs and installed windows for this game to let the browser activate the update. Locks and caches are scoped to this deployment.

- Publish the whole `dist/` folder together. The worker refuses a release if any file doesn't match its hash and tries again on the next visit.
- Don't give `sw.js` a long cache lifetime or rename it. Players find updates through that address.

## Step 4: Verify

1. Open your frontend production URL in a browser.
2. Open it in a second tab or device.
3. Click to connect. You should see both players in the 3D space and be able to hear audio if microphones are enabled!
