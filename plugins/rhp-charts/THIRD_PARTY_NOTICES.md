# Third-party notices

`ui/vendor/rhp.js` is a generated bundle of two MIT-licensed packages. The plugin's own code is
Apache-2.0, like the rest of this repository; the two packages below keep their own licences, which
are shipped in full beside the bundle.

| Package | Version | Licence | Copyright | Source |
|---|---|---|---|---|
| `@bezda/rhp` (rhp, reactive html plots) | 2.2.0 | MIT | Copyright (c) 2023 Anas Bouzid | https://github.com/bezda-team/rhp |
| `solid-js` (Solid, Solid's hyperscript and store) | 1.9.15 | MIT | Copyright (c) 2016-2025 Ryan Carniato | https://github.com/solidjs/solid |

## What was changed

The bundle is built by `scripts/build-vendor.mjs` with esbuild 0.28.2 from the published npm
packages, unmodified, and adds no code of its own beyond the export list. Compared with rhp's own
`@bezda/rhp/standalone` module it leaves out the `html` tagged template: that template compiles
itself with `new Function`, and DS Bot's renderer runs under a Content-Security-Policy with
`script-src 'self'`, which refuses it. Charts in this plugin are written with Solid's hyperscript
(`h`) and `createComponent` instead.

rhp ships no fonts, images or other media, and none of its example assets are bundled here.
