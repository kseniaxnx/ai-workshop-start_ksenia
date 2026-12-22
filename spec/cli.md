# Command line
`./skill-atlas scan <GitHub repository/tree URL | directory>`
Prints the result **at once**; *nothing is stored*.
`GITHUB_TOKEN`, optional: a higher GitHub rate limit.
## Output
```
JetBrains/kotlin · 6 skills
build-tools-bump-gradle-api — Bumps the Gradle API…
  https://github.com/JetBrains/kotlin/blob/<commit>/…
```
- Sorted by **name**; the description's *first sentence*
- One entry per skill; for identical copies, link the lexically first path and print `also in <paths>` for the remaining paths in lexical order
- Warnings go to *stderr*
