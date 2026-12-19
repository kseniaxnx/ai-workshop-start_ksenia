/** A skill found in a repository: its SKILL.md, its name and its copies. */
export type SkillFile = { path: string; name: string; copies: string[] };

/** Where agents keep a repository's own skills. */
export const SKILL_ROOTS = ['.agents/skills', '.claude/skills', '.github/skills'];

/**
 * Skill files directly inside a supported repository-root agent skill directory,
 * named after their containing directory.
 */
export function findSkills(paths: string[], repositoryName: string): SkillFile[] {
  return paths
    .filter((path) => SKILL_ROOTS.some((root) => {
      const relative = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : '';
      return relative.split('/').length === 2 && relative.endsWith('/SKILL.md');
    }))
    .sort()
    .map((path) => ({ path, name: path.split('/').at(-2) ?? repositoryName, copies: [] }));
}
