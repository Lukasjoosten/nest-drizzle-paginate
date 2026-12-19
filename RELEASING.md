# Releasing

## First release (once, by hand)

npm only lets you set up trusted publishing for a package that already exists, so 0.1.0 goes out from your machine:

```sh
npm login
npm publish
```

`prepublishOnly` runs the typecheck, the tests and the build first.

Then, on npmjs.com, open the package settings and add a trusted publisher: GitHub Actions, repository `Lukasjoosten/nest-drizzle-paginate`, workflow `release.yml`. In the GitHub repository, set the variable `RELEASE_ENABLED` to `true` (Settings, Secrets and variables, Actions, Variables), and allow GitHub Actions to create pull requests (Settings, Actions, General).

## Every release after that

1. In the pull request with your change, run `npm run changeset` and describe it. Pick `patch`, `minor` or `major`.
2. Merge it. The release workflow opens a "chore: release" pull request that bumps the version and updates `CHANGELOG.md`.
3. Merge that one. The workflow stages the new version on npm, with provenance and without a token, and creates a draft GitHub release `v<version>` with the changelog entry.
4. Approve it on npmjs.com (the package's Staged Packages tab) or with `npm stage approve <stage-id>`. npm asks for your security key, and only then does the version go live.
5. Publish the draft release on GitHub (Releases). That creates the tag `v<version>` on the release commit. If you forget, the release workflow publishes it on the next push to `main`, once the version is live on npm.

The trusted publisher only allows `npm stage publish`, so nothing reaches npm without that approval.

The draft release is also how the workflow knows a version is already staged: as long as it exists, a push to `main` doesn't stage the same version again. If you reject a staged version, delete its draft release too, or the workflow won't stage it again.
