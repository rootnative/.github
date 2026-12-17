# Security policy

This policy covers each Root Native repository that has no `SECURITY.md` of
its own.

## Supported versions

The latest release of each package gets security fixes. A repository can keep
an older line for an Expo SDK or a React Native version, such as `0.1.x`. Its
docs then name that line, and the newest release of that line gets them too.

| Version | Supported |
| --- | --- |
| Latest release | Yes |
| Newest release of an older line that the docs name | Yes |
| Other older releases | No |

## Report a vulnerability

Don't open a public issue for a security problem.

1. On GitHub, open the repository that has the problem.
2. Open the **Security** tab, and select **Report a vulnerability**.
3. Fill in the private form. Give the affected package, the version, and the
   steps to reproduce.

We reply within 7 days. We publish a fix and an advisory after we confirm the
report.

## Scope

A defect in a package that we publish on npm (`@rootnative/*`) gets the
highest priority. These reports are in scope too:

- A GitHub Actions workflow in our repositories that can leak a secret or a
  token.
- A problem in a docs site, an example app, or the website. These reports get
  a lower priority.
