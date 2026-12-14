# Craft workspace

A workspace of apps, one place. Each app is a folder you can copy, serve or zip on its own;
anything genuinely shared lives once in `libs/` and is vendored into the apps
that use it.

```
apps/
  moneycraft/     finance app (static files, optional PHP dev server)
  wbcraft/        whiteboard idea board (static files)
  syncraft/       notes and boards, OneNote structure (static files)
libs/
  sketch/         hand-drawn geometry kit: seeded wobble, torn paper, arrows
scripts/
  sync-libs.sh    copy libs into the apps that use them
  package.sh      build downloads/<app>-v<version>-<revision>.zip for every app
  builds.html     the download page, copied to downloads/index.html
downloads/        generated packages (gitignored)
```

## The rules

1. **Apps are isolated.** `apps/<name>/` must run with nothing outside itself:
   no imports from a sibling app, no shared root files, no build step. Each app
   folder is also what gets packaged.
2. **Shared code lives once, in `libs/`.** Nothing is copied between apps by
   hand. If two apps need the same thing, it belongs in `libs/`.
3. **Shared code reaches an app by vendoring.** `scripts/sync-libs.sh` copies
   `libs/<lib>/<lib>.js` to `apps/<app>/js/vendor/<lib>.js`, and the app imports
   it with a normal relative import. The vendored file is generated: edit the
   copy in `libs/`, never in the app.
4. **Adding a library:** create `libs/<lib>/<lib>.js`, add a `vendor <app> <lib>`
   line to `scripts/sync-libs.sh`, run it, then import `./vendor/<lib>.js`.
5. **Packages are built, not edited.** `scripts/package.sh` rebuilds every zip in
   `downloads/` from `apps/`, skipping git metadata, `node_modules`, local
   credentials and old zips. The name holds the version and the short git
   revision, for example `syncraft-v1-d558c43.zip`, and a `latest` copy follows
   the newest build. Each zip holds a `REVISION` file. The script also builds
   `craft-tools-<revision>.zip` (the shared libraries and these scripts) and
   writes `downloads/index.html`, the download page for every app.

## Running an app

    cd apps/wbcraft && python3 -m http.server 8000
    cd apps/moneycraft && python3 -m http.server 8000
    cd apps/syncraft && python3 -m http.server 8000

Both are plain static files; open `index.html` through the server rather than
`file://` because the apps use ES modules.

## Checking

    apps/moneycraft/dev: npm run check      # the app's own 1700+ assertions
    node --check <(cat apps/wbcraft/js/app.js)   # syntax, no bundler needed
