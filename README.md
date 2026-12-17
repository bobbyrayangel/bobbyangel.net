# bobbyangel.net

Personal site for Bobby Angel: experience, products and contact.

Plain HTML, CSS and JavaScript. No build step: each page is its own folder with an `index.html`
(`/`, `/experience/`, `/products/`, `/contact/`, `/small-business/`, `/dashboard/`, `/production-control/`), sharing `site.css`.
`/three-way-match/` is the AP three-way match demo: a browser port of `three-way-match/match.py`, kept in step by `three-way-match/tests/parity_test.py`.
`/production-control/` is a self-contained demo (fictional data, stored in the visitor's browser).
`/small-business/` is unlisted (noindex, not in the menu or sitemap).
Hosted on Vercel and deployed automatically on every push to `main`.

## Site rules (SEO and security)

- The site lives at `https://www.bobbyangel.net`. The apex `bobbyangel.net` redirects to www. Use the www host in every canonical tag, `og:url`, JSON-LD URL, `sitemap.xml` and `robots.txt`.
- `vercel.json` sets `cleanUrls` and `trailingSlash`, so `/page.html`, `/page` and `/page/` all go to `/page/`. Link to the `/page/` form.
- The Content-Security-Policy in `vercel.json` allows no inline JavaScript except two scripts, by SHA-256 hash: the `document.documentElement.classList.add('js')` line in each page head, and the hash-redirect script in the head of `index.html`. If you change either script, or add an inline `<script>`, the browser blocks it. Put new code in a `.js` file, or update the hash in `vercel.json`.
- Fonts (Inter, JetBrains Mono) are self-hosted in `/fonts/` (SIL Open Font License). Do not add Google Fonts links: the CSP blocks them.
- Project screenshots: keep the `.jpg` source in `img/work/` and also make `-640.webp` and `-1280.webp` copies for `srcset`.
