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
