# Stage 7C.6B — Historical clean-install replay proposal

Design only. No migration/history change or new initialization procedure was executed.

## Confirmed failure

Migration: `20261104100000_class_session_occurrence_identity`.
Retained normal empty-database `pnpm db:deploy` exit: 1, database
`activityos_c6r_empty_replay_20261112`. Prior migrations ran successfully; this
migration has an unfinished row, retained without manual repair. PostgreSQL log:

> Occurrence identity backfill candidate session, organization, schedule, date or origin mismatch

Timestamp: 2026-11-12 05:56:17.011 UTC. Prisma subsequently reported the transaction
aborted, masking the earlier assertion; the PostgreSQL log identifies the assertion.

The SQL adds source_occurrence_date in a transaction, then validates exactly 24
hard-coded original session IDs, schedule IDs and dates. Each must belong to the
pilot organization, remain LEGACY_UNCLASSIFIED, retain the expected sessionDate,
and have exactly one matching CREATED history event. Missing rows on a truly empty
installation necessarily fail. The transaction rolls back its column/backfill/index.
The candidate list also contains uniqueness and populated-identity guards. No rows
were invented to make the check pass.

This is **not exclusively an empty-database risk**: any database attempting that
historical migration without the exact data would fail, including another pilot or
a different pre-migration dataset. The original has already successfully applied it;
its checksum matches and all original records remain protected. Stage 7C does not
attempt to rerun that migration. A fresh original restore applied C1, C4 and the new
TRUNCATE guard normally and preserved data. Existing-database upgrade is therefore
supported by direct evidence, conditional on an unchanged baseline and new preflight.

## Why a later migration alone cannot repair it

A normal deployment stops at the earlier assertion before reaching any newly added
migration. Adding a forward-only migration after it cannot solve the initial replay
failure. A companion migration that sorts before an already applied historical entry
would be a risky history intervention, not an ordinary forward fix. Fabricating the
24 pilot sessions, removing guards or force-marking failed execution is unacceptable.

For the existing original database, leave history unchanged and use the verified
pending-upgrade path. This clean-install defect may be deferred only for that exact
local-upgrade scope with explicit acknowledgement; it blocks fresh-install claims.

## Proposed separate fresh-install baseline track

1. Authorize a separate design/implementation task. Keep all original migration bytes,
   original metadata, reconciliation incident documentation and backups unchanged.
2. Produce a versioned, schema-only initialization baseline for **new empty databases**
   from the verified final Stage 7C schema, with an independent migration directory /
   configuration selected explicitly. Do not replace the existing deployment history.
3. Include SQL not represented by Prisma models: enums, extensions (btree_gist),
   partial/exclusion indexes, composite/candidate keys, CHECKs, functions, deferred
   validators, triggers and ALWAYS enable states. A Prisma model diff alone is
   insufficient. Explicitly exclude all pilot IDs, business-data backfills, credentials,
   original migration-history rows and protected application rows.
4. Define truthful baseline metadata and subsequent upgrade routing. A fresh baseline
   is newly executed schema initialization, not a claim that data-specific historical
   backfills ran. Do not copy original _prisma_migrations rows into an empty schema.
5. Maintain both tracks through the cutover until a separately approved, audited
   convergence strategy exists. Reject ambiguous configurations and existing nonempty
   targets. Do not allow an initializer to run against activityos or recovery DBs.
6. Rehearse creation on two fresh PostgreSQL 17.11 databases without seed data or
   pilot fixtures. Compare complete schema/enum/function/index/constraint/trigger
   inventories against the verified final schema; whitelist only proven deparser or
   ownership differences. Verify all application datasets empty.
7. Generate current Prisma client and run synthetic tenant, ledger, booking, attendance,
   TRUNCATE/CASCADE, concurrency, rollback and browser cases. Test baseline-to-next
   upgrade and original-history-to-next upgrade separately; preserve both histories.
8. Record exact commands, checksums, metadata effects and a clean-install runbook.
   Obtain approval before any history-convergence action on an existing database.

Risks: two-track drift; missing handwritten SQL; accidentally accepting nonempty
DBs; unsupported history convergence; treating schema-only equivalence as historical
execution equivalence. Mitigate with independent inventory tests and explicit target
routing. No baselining / migrate resolve operation is authorized here.

Prisma's v6 documentation describes baselining as migration-history initialization
for an existing schema, with explicit migration markers; it is not permission to
pretend a failed data backfill succeeded. See [v6 baselining](https://www.prisma.io/docs/orm/v6/prisma-migrate/workflows/baselining)
and [v6 CLI reference](https://www.prisma.io/docs/orm/v6/reference/prisma-cli-reference).
The separate initialization proposal above still requires installed-version testing
and approval; it is not an implemented or verified Prisma configuration.
