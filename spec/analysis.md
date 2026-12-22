# Repository analysis
## Input
A **GitHub repository** URL, a GitHub tree URL ending in `/tree/<ref>`, or a local directory
## Output
Every agent skill: **name**, **description**, **link**
## Architecture
Core: fetch → find → parse. CLI: a *thin client*.
Skill: id = `repo:path`, name, description, commit
## Details
- Discover only `SKILL.md` files directly inside a skill directory under the repository-root `.agents/skills`, `.claude/skills`, or `.github/skills` roots
- A repository URL scans its default branch; a tree URL scans the specified commit, branch, or tag ref
- Resolve the selected ref to a commit and use that commit for both file discovery and file reads
- Ignore `SKILL.md` files everywhere else, including `agent/skills`, product resources, and test fixtures
- Files with the same resolved name and identical content after normalizing line endings and terminal newlines are copies of one skill; files that differ remain separate skills
- **GitHub API**, no clone; *under 5 s* for intellij-community
- The name: front matter, else the directory
- The link pins the *scanned commit*
- Malformed front matter → a *warning*, the scan goes on
- Unreachable repository → a clear message, exit code 1
