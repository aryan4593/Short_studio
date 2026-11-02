# ADR-0001: JavaScript Monorepo and Prisma JavaScript Client

- **Status:** Accepted
- **Date:** 2026-11-02
- **Owners:** Project owner

## Context

The project owner requires modern JavaScript/JSX across application source, with no TypeScript source/configuration. Prisma must remain in native `.prisma` format and use its JavaScript client.

## Alternatives considered

- Use Prisma 7's newer `prisma-client` generator, which emits TypeScript source and would violate the repository language constraint.
- Use Prisma 6's `prisma-client-js` generator, which provides a JavaScript runtime client package and keeps generated runtime code in ignored `node_modules`.

## Decision

Use JavaScript ES modules and JSX for authored source, JSDoc where helpful, and Prisma 6 `prisma-client-js` for the generated runtime client. Keep the Prisma schema in `packages/database/prisma/schema.prisma`.

## Consequences

- The Prisma client can be consumed from JavaScript without introducing generated `.ts` files into the repository.
- Prisma's current documentation marks `prisma-client-js` deprecated as of Prisma 7, where the newer `prisma-client` generator emits TypeScript source. This project deliberately stays on Prisma 6 to honor the JavaScript-only requirement; revisit this decision if a supported JavaScript-output generator becomes available. See [Prisma generator documentation](https://www.prisma.io/docs/orm/v6/prisma-schema/overview/generators).
- JSDoc and runtime Zod validation provide editor hints and input validation without a TypeScript build step.
