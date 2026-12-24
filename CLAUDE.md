# CarbUp

@AGENTS.md

## Release notes: update them with every change

Every pull request that changes what the app does must update the release
notes in the same PR. Do this as part of the change, before committing.

There are two places to update, and they must agree:

1. **`app/settings/changelog/page.tsx`** (the in-app "What's New" page):
   plain language for users. Say what they'll notice, not how it's built. No
   file names, function names or jargon. Fixes start with "Fixed:".
2. **`CHANGELOG.md`**: the technical version for developers, under
   `### Added`, `### Changed` and `### Fixed`. File paths, routes and
   function names belong here.

### Which version to add it to

- If the top entry is **unreleased** (its version isn't on `main` yet), add
  your notes to that entry.
- If the top entry is already on `main`, start a new entry and bump the
  version in all four files: `package.json`, `lib/app-meta.ts`
  (`APP_VERSION`), and both release-notes files. Pre-1.0, so new features bump
  the minor version (0.4.0 → 0.5.0); fixes or internal work alone bump the
  patch version (0.4.0 → 0.4.1).
- Give each new entry a short title: `## [0.5.0] — Title` in `CHANGELOG.md`,
  `"0.5.0 — Title"` in the `InfoBlock` on the page.

### What to include

- User-facing features, changes and fixes go in both files.
- Internal work (CI, tests, refactors, dependency updates) goes in
  `CHANGELOG.md` only, unless users would notice it (for example, faster pages).
- Every version still gets an entry on the What's New page. If a release is
  all internal work, write one plain line saying so (see 0.6.3).

### Catching up

If the notes are behind (commits on `main` since the last release-notes update
that aren't covered), add the missing items too. To find them:

```bash
git log --no-merges --oneline $(git log -1 --format=%h -- CHANGELOG.md)..HEAD
```

### In the PR description

Mention the release-notes update in the PR description (for example,
"Release notes: added to 0.5.0").
