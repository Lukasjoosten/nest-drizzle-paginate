# Security

## Reporting a vulnerability

Please don't open a public issue. Report it privately through GitHub instead: on the repository's **Security** tab, choose **Report a vulnerability**. Only the maintainer sees the report, and you'll get an answer there.

Useful to include: the version, what an attacker can do, and a way to reproduce it.

## Supported versions

Fixes go into the latest release. While the package is at 0.x, that's the latest minor version.

## Releases

Every version on npm is built by the release workflow in this repository, with a provenance statement, and only goes live after the maintainer approves it with a security key. `npm audit signatures` checks the provenance of what you installed.
