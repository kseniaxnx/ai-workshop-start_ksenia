import { findSkills, type SkillFile } from './find.ts';
import { sortSkills, type Repository, type Skill } from './model.ts';
import { parseSkill } from './parse.ts';

/** A repository to scan: its files, and how to read them. */
export type Source = {
  repository: Repository;
  /** Every file path, relative to the repository root. */
  paths: string[];
  /** What listing the files had to leave out. */
  warnings: string[];
  /** The file's bytes, or undefined if it is not there. */
  read(path: string): Promise<Uint8Array | undefined>;
};

export type ScanResult = {
  repository: Repository;
  skills: Skill[];
  warnings: string[];
  /** The original Markdown for each unique skill, keyed by skill id. */
  documents: Record<string, string>;
};

/** fetch → find → parse. Nothing is stored: the result is all there is. */
export async function scan(source: Source): Promise<ScanResult> {
  const files = findSkills(source.paths, source.repository.name);
  // The files are read at the same time: on GitHub, each one is a request.
  const results = await Promise.all(files.map((file) => readSkill(source, file)));
  const unique: { skill: Skill; content: string }[] = [];
  for (const { skill, content } of results) {
    if (!skill || content === undefined) continue;
    const duplicate = unique.find((candidate) =>
      candidate.skill.name === skill.name && sameContent(candidate.content, content),
    );
    if (duplicate) duplicate.skill.copies.push(skill.path);
    else unique.push({ skill, content });
  }
  return {
    repository: source.repository,
    skills: sortSkills(unique.map(({ skill }) => skill)),
    warnings: [...source.warnings, ...results.flatMap((result) => (result.warning ? [result.warning] : []))],
    documents: Object.fromEntries(unique.map(({ skill, content }) => [skill.id, content])),
  };
}

async function readSkill(
  source: Source,
  file: SkillFile,
): Promise<{ skill?: Skill; content?: string; warning?: string }> {
  const bytes = await source.read(file.path);
  if (!bytes) return { warning: `${file.path}: listed, but not found at the scanned commit; skipped` };
  const content = new TextDecoder().decode(bytes);
  const parsed = parseSkill(content);
  const skill: Skill = {
    id: `${source.repository.id}:${file.path}`,
    repository: source.repository.id,
    path: file.path,
    name: parsed.name ?? file.name,
    description: parsed.description,
    commit: source.repository.commit,
    copies: file.copies,
  };
  return { skill, content, warning: parsed.warning && `${file.path}: ${parsed.warning}` };
}

function sameContent(left: string, right: string): boolean {
  const normalize = (content: string) => content.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  return normalize(left) === normalize(right);
}
