# Local web view

## Run
`npm run web` serves the view at `http://127.0.0.1:3000`. `PORT` changes the port; `GITHUB_TOKEN` is optional and raises GitHub API limits.

## Interface
- The repository field accepts `owner/repo` or a GitHub repository URL.
- Scanning lists the repository's skills in the scanner's name order, with each skill's name and description.
- Selecting a skill shows its original `SKILL.md` as plain Markdown text, along with its repository path.
- An empty scan, scanner warnings, and scan errors are visible in the page.
- Scans are transient; the app does not save repository or skill data.

## Local API
- `GET /` serves the web view.
- `POST /api/scan` accepts JSON `{ "repository": "owner/repo" }` or a GitHub URL and returns the repository, skills, warnings, and each unique skill's Markdown keyed by skill id.
- Invalid JSON or repository input returns HTTP 400 with a readable error. GitHub failures return HTTP 502 with a readable error.
- Markdown is displayed as text, never interpreted as HTML.

## Integration coverage
- Page serving and the initial scan/reader controls.
- Both supported repository input forms, sorted scan results, and readable skill contents.
- Empty results and malformed-front-matter warnings.
- Invalid input and unavailable GitHub repositories.
- Browser submission, skill selection, and plain-text Markdown display.