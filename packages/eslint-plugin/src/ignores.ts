import { globToRegExp } from "@gml-lint/checker";
import { loadProject } from "@gml-lint/project";
import { dirname, relative, resolve } from "node:path";

/**
 * ESLint `ignores` patterns for the resources in Asset Browser folders, e.g.
 * `assetFolderIgnores("Game", ["Extensions/**"])`. Paths are relative to
 * `baseDir` (default: the working directory).
 *
 * Resources are matched by name prefix where possible (`scripts/Vinyl*`),
 * because ESLint tests every file against every pattern and a pattern per
 * file is slow on large projects.
 */
export function assetFolderIgnores(project: string, folders: string[], baseDir = process.cwd()): string[] {
  const p = loadProject(resolve(baseDir, project));
  const patterns = folders.map((f) => globToRegExp(f));

  // Resource directories (objects/obj_x, sprites/spr_x, ...) grouped by parent directory
  const byParent = new Map<string, Map<string, boolean>>();
  for (const res of p.resources.values()) {
    const ignored = patterns.some((re) => re.test(`${res.folder ? res.folder + "/" : ""}${res.name}`));
    const dir = relative(baseDir, dirname(res.yyPath)).replace(/\\/g, "/");
    const parent = dirname(dir);
    const names = byParent.get(parent) ?? new Map<string, boolean>();
    names.set(dir.slice(parent.length + 1), ignored);
    byParent.set(parent, names);
  }

  const out: string[] = [];
  for (const [parent, names] of byParent) {
    const kept = [...names].filter(([, ignored]) => !ignored).map(([n]) => n.toLowerCase());
    const covered: string[] = [];
    for (const name of [...names].filter(([, ignored]) => ignored).map(([n]) => n).sort()) {
      if (covered.some((prefix) => name.startsWith(prefix))) continue;
      // Shortest prefix that no kept resource starts with; the name itself if a kept one starts with all of it
      let len = 1;
      while (len <= name.length && kept.some((k) => k.startsWith(name.slice(0, len).toLowerCase()))) len++;
      if (len > name.length) {
        out.push(`${parent}/${name}/**`);
        continue;
      }
      const prefix = name.slice(0, len);
      covered.push(prefix);
      out.push(`${parent}/${prefix}*/**`);
    }
  }
  return out;
}
