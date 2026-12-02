# Roamio

A responsive travel-planning website connected to the existing Project 5 Colab agent. The frontend is independent of the notebook and can be hosted on GitHub Pages.

## Run on your computer

Install Node.js 24 LTS, then open this folder in VS Code:

```sh
npm ci
npm run dev
```

Open the localhost address printed in the terminal. To check the production build:

```sh
npm run build
npm run preview
```

## Put it on GitHub and get a website link

1. Create a new **public** GitHub repository, for example `roamio`.
2. Upload the contents of **this `roamio-web` folder** to the repository root. Include `.github/workflows/deploy.yml`, `package.json`, `package-lock.json`, `index.html`, `src`, and `public`. Do not upload `node_modules`, notebooks, secrets, or the parent workspace.
3. Use `main` as the repository's default branch.
4. In the repository, open **Settings → Pages → Build and deployment → Source → GitHub Actions**.
5. Open **Actions → Deploy Roamio to GitHub Pages → Run workflow**. Future pushes to `main` deploy automatically.
6. After the workflow succeeds, use the website URL shown in **Settings → Pages**. It will normally be `https://YOUR-USERNAME.github.io/roamio/`.

The repository link shows source code. The **GitHub Pages link** opens the actual website. This project uses relative asset paths so it also works under a repository subdirectory.

If you prefer Git commands, run these from this folder after creating the empty repository:

```sh
git init
git add .
git commit -m "Build Roamio travel frontend"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/roamio.git
git push -u origin main
```

## Connect the Colab backend

The current public Gradio URL is in `public/roamio-config.json`. The expected endpoint is `/p5_demo_reply`, with one public input named `message` and one Markdown string output. The Gradio client manages the hidden `gr.State` automatically.

```json
{
  "backendUrl": "https://YOUR-CURRENT-LINK.gradio.live",
  "endpoint": "/p5_demo_reply"
}
```

The current notebook does not need a frontend-specific code change. Its deployment cell must have finished and its Colab session must remain connected. The website uses the official `@gradio/client`; it does not call Gemini directly.

**After Colab restarts:**

1. Run the Project 5 dependency/setup cells, model/tools/memory setup, graph definitions, and the saved single-fix setup that creates `p5_fixed_app`.
2. Run the Gradio deployment cell defining `p5_demo_reply` and calling `p5_demo.launch(share=True, ...)`. Keep that session running. You do not need to rerun baseline, revised, or jury evaluations just to serve the app.
3. Copy the new public `https://…gradio.live` URL.
4. To update the website for **everyone**, change `backendUrl` in `public/roamio-config.json` and push to GitHub. Wait for Pages to deploy.
5. To test a different URL in **your browser only**, click the connection status in the website, paste the link, and click **Connect**. A saved browser override takes precedence over the website default. Use **Use website default**, then **Connect**, to return to the published URL.

GitHub Pages hosts the interface; it does not keep Colab running. If the backend stops, the site still loads and saved journeys remain readable, but it cannot generate answers. Share links are temporary. No API keys or database credentials belong in this repository or in its public configuration.

## What works

- Live requests to the Colab agent, with queue status, elapsed time, a waiting limit, and explicit error messages.
- Responsive desktop/mobile planner, sample prompts, connection settings, and an in-app guide.
- First-visit name prompt and a personal “Hello, name” greeting. The name can be changed or skipped and is stored only in the browser, not sent as part of agent requests.
- Saved journeys on the current device, copy answer, Markdown export, and clear-history confirmation.
- Sanitized Markdown answers and safe external links.
- Separate Gradio sessions for new journeys during a page visit.

### Conversation and memory behavior

The existing backend creates a fresh graph thread per request. The frontend sends **only the text currently submitted**, not the entire local transcript. Include relevant trip details in each request. Ask explicitly to save preferences when needed.

Each journey gets its own Gradio client session during the page visit. Switching back to that journey can reuse the session. Reloading the page creates a new session; loading saved chat history does not restore the old server identity. Clearing local history does not delete memories already stored by the backend.

Up to 30 journeys, with the latest 80 messages each, are retained in local browser storage. Browser storage can be cleared or unavailable; use **Save conversation** for an external copy. This is a public demo without user accounts.

**Stop waiting** disconnects this request from the interface and cancels queued work where supported. A request already running on the Python server may continue. Retry only when you intend to send another request.

## Check the interface

```sh
npm test
```

The Playwright tests use installed Google Chrome and mocked server responses. They test navigation, local history, safe rendering, errors, cancellation, and connection settings without using model quota. The real browser-to-Colab request is checked separately during development.

## Files

- `src/main.js`: interface interactions and request lifecycle.
- `src/backend.js`: public URL validation and Gradio adapter.
- `src/storage.js`: local conversation persistence.
- `src/style.css`: responsive visual design.
- `public/roamio-config.json`: public backend configuration.
- `.github/workflows/deploy.yml`: GitHub Pages deployment.
- `ASSETS.md`: original visual and generation prompt.

References: [Gradio JavaScript client](https://gradio.app/guides/getting-started-with-the-js-client), [Gradio sharing](https://gradio.app/guides/sharing-your-app), [GitHub Pages workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
