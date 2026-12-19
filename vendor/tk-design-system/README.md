# TK Design System

This app uses the private `tk-design-system` package from commit
`508cb7b5f5d88968c582812c7bedbef89f62774c` (version 0.1.0). Its git checkout
omits the built exports. The archive lets a clean checkout and CI use
`npm ci` without a second repository or private registry.

To update, build a clean copy of the desired revision with `npm ci` and
`npm run build` in the design system repository. In that temporary copy,
pin the direct runtime dependencies to their lockfile versions and run
`npm pack --ignore-scripts`. Place the archive here with the short commit
hash before `.tgz`, install the new file with `npm install ./vendor/tk-design-system/<filename>`,
and retire the previous archive. Update the revision above and run
`npm run validate` and `npm run build`.

The app imports TK core, the Bureau theme and its three variable font
families. The remaining themes, emoji font and WebGL scenery are optional.
