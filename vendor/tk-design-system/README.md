# TK Design System

The game uses a built copy of `tk-design-system` 0.1.0 from revision
`508cb7b5f5d88968c582812c7bedbef89f62774c`. The package archive contains
only `package.json` and `dist/`. This lets a clean checkout install the
components, styles and types with `npm ci` while keeping the source tree
out of the game repository.

To update the archive, build the selected revision in a temporary copy of the
design system using `npm ci` and `npm run build`. Pin direct runtime dependencies
to their lockfile versions. Copy the manifest and built `dist/` directory into
an empty staging folder. In that manifest, set `files` to `["dist"]`, remove
exports that refer to `src/`, and remove the development scripts and dev
dependencies. Run `npm pack --ignore-scripts` from that folder. Check the
archive for source files and source maps before adding it here.

Use the short revision in the filename and install it with
`npm install ./vendor/tk-design-system/<filename>`. Update this document,
retire the previous archive and verify a clean install with `npm run validate`
and `npm run build`.
