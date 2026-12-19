# fixture

A small repository for the tests.

| Path | Case |
| --- | --- |
| `.claude/skills/commits` | a skill |
| `.github/skills/code-style` | a skill in another agent's folder |
| `.agents/skills/commits` | a byte-identical copy of the `.claude` skill |
| `.agents/skills/code-style` | same name as another skill, but different content |
| `.agents/skills/release-checklist` | malformed front matter |
| `agent/skills/writing-lint-checks` | not a supported agent skill root |
| `plugins/mcp-tools/resources/skills/mps-aspect-generator` | product resource, not a repository skill |
| `integration-tests/src/jvmTest/resources/skills/weather-retrieval` | test fixture, not a repository skill |
