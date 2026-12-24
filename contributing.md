# Contributing

You can help by reporting bugs, suggesting mutators or submitting a pull
request.

## How to Contribute

### Reporting Issues

Search [existing issues](https://github.com/mootantjs/plugin-react/issues)
before opening a new one. For a bug report, name the failing behavior in the
title and include:

- Your versions of the plugin, Mootant, React and Node.js
- Your Mootant configuration
- The smallest code example and steps that reproduce the problem
- The expected result and the actual result, including error output

For a missing, wrong or useless mutant, include the smallest snippet that shows
it, the output of `mootant list <file> --skipped` and the mutant you expected.

A problem that also happens without the plugin belongs to
[Mootant](https://github.com/mootantjs/mootant/issues).

### Suggesting Mutators

Show a bug in real React code that the mutants would catch and the built-in
mutators miss. Describe the test that kills the mutants: a mutator is useful
only when such a test checks something users see.

## Pull Requests

### Prerequisites

- Node.js 26, matching the version used in CI
- pnpm 12
- Git

### Submit a Pull Request

1. **Fork & Clone**

   ```bash
   git clone https://github.com/your-username/plugin-react.git
   cd plugin-react
   ```

2. **Install Dependencies**

   ```bash
   pnpm install
   ```

3. **Create Feature Branch**

   ```bash
   git checkout -b feature/your-feature-name
   ```

4. **Make Changes**
   - Follow existing code style
   - Add or update tests
   - Update the documentation in `docs/` and the readme if required

5. **Run Tests & Checks**

   ```bash
   pnpm test
   ```

6. **Commit Changes**

   ```bash
   git commit -m "feat: add state-setter mutator"
   ```

   Follow [Conventional Commits](https://www.conventionalcommits.org/):
   - `feat:` New feature
   - `fix:` Bug fix
   - `docs:` Documentation changes
   - `style:` Code style changes (formatting, etc)
   - `refactor:` Code refactoring
   - `test:` Test changes
   - `chore:` Build process or auxiliary tool changes
   - `perf:` Performance improvements

7. **Push & Create PR**
   ```bash
   git push origin feature/your-feature-name
   ```

## Development Setup

### Project Structure

```
plugin-react/
├── docs/              # Documentation page of each mutator
├── mutators/          # Mutators, one per file
├── test/              # Tests (Vitest), at the path of the file under test
│   └── helpers/       # Test helpers
└── index.ts           # Plugin: mutators and presets
```

### Available Scripts

```bash
# Build
pnpm build          # Build the package (Vite)

# Documentation site
pnpm docs:dev       # Server that updates the site as files change (Moopress)
pnpm docs:build     # Build the site in .moopress/dist

# Full test suite
pnpm test           # Runs all test:* scripts

# Focused checks
pnpm test:unit      # Unit tests with coverage (Vitest)
pnpm test:js        # ESLint
pnpm test:types     # TypeScript type check (no emit)
pnpm test:format    # Prettier formatting check
pnpm test:spelling  # Spell check (cspell)
pnpm test:usage     # Unused files/exports/deps (knip)
pnpm test:packages  # Dependency dedupe check
```

## Adding a Mutator

1. Create `mutators/<name>.ts`. A mutator has `meta` with a description and a
   `create(context)` function that returns visitors by AST node type. Each
   visitor returns replacements: the node and its new source text. To remove an
   array element or a call argument, return an empty text for the node as its
   list holds it, such as `{ node: call.arguments[1], text: '' }`: Mootant
   writes the list without it and shows the node as the change.
   [Custom mutators](https://mootant.org/advanced/custom-mutators) describes the
   API.
2. Set `meta.url` to the page of the mutator,
   `https://react.mootant.org/mutators/<name>`, and `meta.validateOptions` to a
   function that returns what is wrong with its options, or null. A mutator
   without options takes `rejectOptions` from
   `mutators/shared/reject-options.ts`.
3. Register it in `index.ts` under `mutators`. Turn it on in the `recommended`
   preset as `./<name>`, unless its mutants are noisy: the `./` keeps the preset
   working under any namespace. For each reason to skip a change, declare a rule
   under `skipRules` with its category and whether it is a heuristic.
4. Add `test/mutators/<name>.test.ts`.
5. Add `docs/<name>.md` with the same sections as the
   [mutator pages](https://mootant.org/mutators) of Mootant, and list the
   skipped changes there.
6. Add a row for the mutator to the table in `readme.md`.

## Testing Guidelines

- Write tests for new features
- Keep coverage at 100%: statements, branches, functions and lines
- Test edge cases and code that the mutator must leave alone
- Use descriptive test names
- Put the test at the path of the file under test: `mutators/<name>.ts` is
  tested in `test/mutators/<name>.test.ts`

Tests list mutants with
[`listMutants`](https://mootant.org/advanced/custom-mutators#check-the-mutator)
from `mootant/testing`, in the process of Vitest, so it measures the coverage of
the mutators. `listMutations` from `test/helpers/list-mutations.ts` lists the
mutants of a TSX snippet with the plugin registered as `react` and returns each
mutated version of the code:

```typescript
import { describe, expect, it } from 'vitest'

import { listMutations } from '../helpers/list-mutations'

describe.concurrent('effectDependencies', () => {
  it('removes an empty dependency array', async () => {
    let mutants = await listMutations('useEffect(effect, [])')

    expect(mutants).toStrictEqual(['useEffect(effect)'])
  })
})
```

Pass `mutators` to compare the mutants with those of the built-in mutators, such
as `array-element`. Call `listMutants` itself to check the focus of a mutant,
ignore comments or skipped changes. Unlike a configuration file, it applies no
preset without `extends`, and it rejects the listing when a mutator throws or
writes a mutant that cannot be placed.

`test/index.test.ts` also builds the package with `vite.config.ts`, installs it
into a temporary project and type-checks a configuration against the built
`.d.ts` files.

## Code Style

### TypeScript

- Use `let` for variables; `const` only for true constants such as
  `EFFECT_HOOKS`
- One exported mutator per file, named after the file
- Prefer early returns
- Use meaningful variable names
- Add JSDoc comments to functions, types and their fields

### Formatting

- 2 spaces for indentation
- No semicolons
- Single quotes for strings
- Trailing commas in multiline structures
- Max line length: 80 characters

### File Naming

- Kebab case for files: `effect-dependencies.ts`

## Security

Report vulnerabilities through a
[private vulnerability report](https://github.com/mootantjs/plugin-react/security).
Do not publish the details in a public issue. Allow time for a patch before
disclosure.

## Tips

- Commit messages follow Conventional Commits. A commit-msg hook is configured
  via `simple-git-hooks`. To enable hooks locally after install, run:
  `pnpm exec simple-git-hooks`.
- Use `pnpm` v12 to ensure script features like regex runs (e.g.
  `pnpm run /^test:/`).
