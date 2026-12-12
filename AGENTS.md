# Development instructions

Use the current task and its acceptance criteria to choose scope. Work in small slices that run through the normal product entry points. Keep the responsive web and installed iPhone experiences on the same domain logic and data model.

## Read before changing behavior

- **Product behavior and priorities** → [PRD.md](PRD.md). Use [ROADMAP.md](ROADMAP.md) for sequencing and release gates.
- **Screens and interactions** → [UX.md](UX.md). Check desktop and iPhone states when a shared flow changes.
- **Server boundaries or offline sync** → [ARCHITECTURE.md](ARCHITECTURE.md). Keep grocery calculation and conflict decisions in the server-side groceries module.
- **Storage or migrations** → [DATABASE.md](DATABASE.md). Preserve workspace ownership, pinned recipe revisions, exact quantities, and safe replay of shopping edits.
- **Verification** → [TESTING.md](TESTING.md). Add or update coverage for any changed behavior and run the relevant checks. Use the repository's actual commands once added. Report checks that could not run and any physical iPhone verification still pending.

Amend the relevant spec and its acceptance criteria when a requested change alters a documented rule. Use original recipe fixtures, keep account data out of tests and logs, and preserve existing line endings. Use the [product brief](PRODUCT-BRIEF.md) for reference research and the PRD for this app's proposed behavior.
