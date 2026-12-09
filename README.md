# cyruslcoulter.com

The dashboard serves `dashboard.css` directly. If you add or change Tailwind utility classes, regenerate the stylesheet and commit it with your changes.

```sh
npx --yes tailwindcss@3.4.17 --content './index.html,./dashboard.js,./visitor-messages.js' --output dashboard.css --minify
```
