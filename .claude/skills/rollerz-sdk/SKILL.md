---
name: rollerz-sdk
description: Answers from the Rollerz docs whenever someone builds, ports or launches a game with the Rollerz SDK. Use it for any Rollerz game work or question, such as installing or initializing the SDK, choosing a math engine, playing and collecting rounds, Ragency, errors, logging, analytics, environments, or submitting a game.
---

# Rollerz SDK

The Rollerz docs are the source of truth. Read them before you advise or write code, and do not answer from memory or from this file. There are two docs sites:

- https://rollerz.dev: the production docs.
- https://test.rollerz.dev: the testing environment's docs, which can be ahead of production.

Read the docs of the environment the user's game points at. While they build and playtest, that is usually the testing environment. The examples below use rollerz.dev; the page paths and the token are the same on both.

The docs ask for a sign-in. To open them:

1. Read the docs token from the file .rollerz/docs-token in the user's home folder: ~/.rollerz/docs-token, or %USERPROFILE%\.rollerz\docs-token on Windows.
2. Add ?token=<the token> to every docs address you open, before any # anchor, for example https://rollerz.dev/sdk/engines.html?token=<the token>#go3. The page comes back as its HTML source in plain text.
3. Links found inside a page don't carry the token, so add it again to each one you follow.

Start from the home page, https://rollerz.dev/?token=<the token>, and follow its links to the pages the task needs. Link the pages you used in your answer, without the token. Keep the token out of the user's code and files.

If the token file is missing, or a page answers 401 or shows a sign-in screen, ask the user to sign in to the docs and run the install command shown there.
