# cyruslcoulter.com

The dashboard serves `dashboard.css` directly. If you add or change Tailwind utility classes, regenerate the stylesheet and commit it with your changes.

```sh
npx --yes tailwindcss@3.4.17 --content './index.html,./dashboard.js,./visitor-messages.js' --output dashboard.css --minify
```

Run the first-paint, layout, color control, report and privacy tests with Node 22+ and Chromium.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node --test tests/*.test.cjs
```

## Interactive office (Phase 1, in development)

The 3D office lives in `office/` (see `office/README.md`). It is opened from **Edit Layout → Office**
on desktop only; the Games button is also only shown while the editor is unlocked. After changing
`office/src`, rebuild the committed bundle:

```sh
cd office && npm install --no-save && npm run build
```
