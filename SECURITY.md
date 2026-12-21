# Security policy

## Reporting a vulnerability

**Do not open a public issue, discussion or pull request for a security
problem.** Report it privately through GitHub:

**[Report a vulnerability](https://github.com/ikramhasan/next-ai-boilerplate/security/advisories/new)**
(the repository's Security tab > Report a vulnerability).

Please include:

- what an attacker can do, and what they need first (an account, an admin
  session, a shared link, a malicious web page the model reads, …);
- the steps or a proof of concept, against a local setup (`pnpm dev` with
  `AI_MOCK=true` is enough for most of the app);
- the commit you tested.

You will get an answer within seven days. Once a fix is ready, we agree on a
disclosure date together, and you are credited in the advisory unless you
prefer not to be.

## Supported versions

This is a template, not a released package: only the latest commit of `main`
receives fixes. Projects started from it should watch this repository's
security advisories and apply fixes themselves.

## Scope

In scope is the code in this repository, and in particular the guarantees it
documents in [`AGENTS.md`](./AGENTS.md) and
[`docs/architecture.md`](./docs/architecture.md), for example:

- reading or changing another user's chats, files, memory, credits or
  subscription;
- reaching admin power, or an admin reading a conversation without the audit
  record;
- a shared chat revealing more than its snapshot, or reaching someone who was
  not invited;
- spending credits or provider money without being charged, or charging
  someone else;
- the billing webhook or a provider callback accepting something it should
  not;
- the workflow routes (`/.well-known/workflow/*`) answering anyone but the
  server's own worker;
- content the model reads (a web page, a connected app's data, an attachment)
  making it send data out or act without the user's approval.

Out of scope:

- a deployment someone operates themselves, and its configuration;
- vulnerabilities in dependencies with no way to exploit them through this
  app (report those upstream);
- denial of service by sheer volume, spam, and social engineering;
- the scripted mock providers (`AI_MOCK`, `COMPOSIO_MOCK`, `CREEM_MOCK`), which
  are for development and tests only.

## Safe harbor

We will not pursue anyone who researches in good faith: testing only against
their own local setup or accounts they own, not accessing other people's
data, and giving us reasonable time to fix a problem before disclosing it.
