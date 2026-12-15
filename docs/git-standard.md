# Git and delivery standards

English | [中文](git-standard.zh.md)

## Branch management

This repository follows trunk-based development. Keep `main`, the sole long-lived integration and delivery branch, ready to build, test and release.

1. **Choose a branch.** Run `git status --short --branch` before starting or switching tasks. Before creating a branch, run `git fetch origin` and branch from the latest `origin/main`. Use short-lived `feat/*`, `docs/*`, `chore/*` and `fix/*` branches for features, documentation, maintenance and bug fixes respectively. Confirm the branch, base and scope when resuming work. If the branch serves another task or contains unrelated changes, preserve that checkout and use a separate worktree on an appropriate branch.
2. **Merge through review.** Use Conventional Commits 1.0.0. Each short-lived branch requires local pre-commit checks, a pull request targeting `main`, automated CI and a human or advanced AI code review. CI repeats the local pre-commit checks. After an update, the checks and review must cover the latest commit. Stop the merge and report any missing evidence. Never push directly to `main` or bypass branch protection.
3. **Freeze a candidate.** Select a commit on `main` and create a SemVer 2.0.0 tag `vX.Y.Z-rc.N`, starting at 1 for each version. Record the tag, commit SHA and artifact digest. Run CI on that SHA and deploy the artifact by digest to the test environment for QA and applicable UAT. A prior review counts if it still covers the entire candidate. Release only after all required checks pass.
4. **Resolve failures.** After fixing a temporary environment or CI issue, rerun the affected checks on the same commit. For a product fix, branch from current `main` under `fix/*` and follow the same pull request process. A code, version file or artifact change requires a new candidate. Test all changes, verify each fix and repeat the affected regression checks.
5. **Release the verified artifact.** The release tag `vX.Y.Z` and final candidate tag must point to the same approved SHA. Deploy that same artifact digest to production. Development on `main` can continue during acceptance. Keep the candidate fixed and never move, overwrite or replace published candidate tags, release tags or their artifacts.

## Commit messages

Write the subject description, commit body and change description in Chinese. Keep the Conventional Commits type and optional scope. Preserve package names, commands, paths and code identifiers verbatim.

```text
docs(agentos): 同步员工插件的中英文安装说明
```

## Product requirements

- **Independent operation.** The AgentOS connection is optional. The old xasp and weaver-work-cli projects are references only. Deliverables must run independently of their code, processes, Python runtimes and private Harness files.
- **Separate authentication.** Implement OA independently using the verified custom xasp CLI protocol. Manage the AgentOS account, OA application session and OA operator separately. Never infer employee identity from a username.
- **Shared implementation.** The CLI and MCP share operation definitions and executors. Skills guide tasks. Code enforces business rules.
- **Production acceptance.** Every completion claim requires reproducible evidence. Record protocol and failure tests using test doubles separately from integration results in a real environment.

## Scope control

- **Identify the development target.** Before starting or switching work, match the requested change to a current task ID and a specific failure or acceptance criterion. Limit work to that outcome. Record unrelated issues for consideration and continue the current batch. When the user redirects the work, update the milestone record before switching tasks.
- Proceed with related fixes, necessary tests, local refactoring and patches to existing dependencies while preserving public behavior and the current goal. No separate confirmation is needed for each step.
- Follow the milestone scope-change process for new business areas, additional forms, breaking changes to public APIs, authentication replacements, new required services, broader platform support or reduced acceptance criteria.
- When the user explicitly authorizes a change, record the basis and proceed. Otherwise record proposed extensions for consideration and continue unaffected tasks.
- Record the specific blocker and any independent work when an external API or credentials are unavailable. Leave unverified features incomplete. Empty handlers, fake data and silently degraded behavior cannot establish acceptance.

## Implementation complexity

- Keep interfaces small and give each module a complete responsibility. Introduce an adapter where implementations genuinely vary. Each abstraction must solve current duplication or a concrete caller need.
- Document the role of each runtime dependency and the limitation of existing options. Centralize input, output, credentials, errors and state in the shared runtime. Keep domain rules and semantics in the relevant business code.
- Add a shortcut only when it improves orchestration or default behavior. Keep one authoritative definition for equivalent commands, parameter schemas and business rules.
- Add directories, modules and tests for tasks in development. Keep future ideas on the candidate list. Defer plugin platforms, generic workflow engines and placeholder business layers until needed.
- Test realistic risks through public operations or module interfaces. Avoid duplicating implementation details in tests or building a test framework for low-impact documentation edits.

## Verification and local operations

- Run `df` before compiling, testing, packaging or running isolated checks. If free space falls below 50 GB or the task's build cache exceeds 20 GB, first assess and reclaim safe outputs from this task.
- Copy only source, locks and required configuration into isolated checkouts. Exclude dependencies, virtual environments and build directories. Keep logs and deliverables outside temporary build caches.
- Remove only rebuildable caches created for this task or explicitly authorized by the user. Check paths, Git tracking, locks and active use. Preserve source, history, databases and unconfirmed user files. Run `df` again to measure the change.
- Run the configured checks relevant to the change and record commands, exit status and report paths. Initial verification setup belongs to M1. Stop expanding the scope once the necessary checks pass.
- Perform integration writes only in designated test environments with authorization. Keep secrets out of source, documentation, logs and test reports.
- Use CLIs or APIs for file, Git and build operations. When a local UI is necessary, prefer arc_driver. Verify its capabilities and the exact window first, check important outcomes and restore any hidden or minimized windows afterward.

## Documentation maintenance

Record development status only in [development milestones](development-milestones.md). Update the implementation plan and tests when public technical requirements change. Regenerate derived content from its source. Keep root instructions short and maintain business details with their owners.

## Batch development and acceptance (user instruction of 2026-11-08)

- Complete the outstanding milestone work before the combined regression, packaging, cross-platform, host and real-environment checks. Avoid separate development builds and production integration runs for every small feature.
- During development, run affected type checks and focused tests. Address compilation, protocol and state issues early. Verify a single candidate artifact when closing the batch.
- Record implementation and acceptance separately. If an external requirement or API is missing, record the blocker and continue independent tasks. Keep placeholders and fake data out of acceptance results.
- These instructions govern timing only. Preserve the business scope, production authorizations and acceptance criteria. Business forms remain draft-only. Batch development never authorizes submission.
