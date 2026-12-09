# bobbyangel.net

Personal site for Bobby Angel: experience, products and contact.

Plain HTML, CSS and JavaScript. No build step: each page is its own folder with an `index.html`
(`/`, `/experience/`, `/products/`, `/contact/`, `/small-business/`, `/dashboard/`, `/production-control/`), sharing `site.css`.
`/three-way-match/` is the AP three-way match demo: a browser port of `three-way-match/match.py`, kept in step by `three-way-match/tests/parity_test.py`.
`/production-control/` is a self-contained demo (fictional data, stored in the visitor's browser).
`/small-business/` is unlisted (noindex, not in the menu or sitemap).
Hosted on Vercel and deployed automatically on every push to `main`.
