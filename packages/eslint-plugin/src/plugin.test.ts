import { Linter } from "eslint";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import gml, { assetFolderIgnores, getParserServices } from "./index.js";

function lint(code: string, rules: Record<string, unknown>, extra: object[] = []) {
  const linter = new Linter({ configType: "flat" });
  return linter.verify(
    code,
    [
      {
        files: ["**/*.gml"],
        plugins: { gml: gml as never },
        language: "gml/gml",
        languageOptions: { project: false },
        rules: rules as never,
      },
      ...(extra as never[]),
    ],
    { filename: "test.gml" },
  );
}

describe("eslint-plugin-gml", () => {
  it("exposes configs and rules", () => {
    expect(gml.configs.recommended.rules["gml/no-break-outside-loop"]).toBe("error");
    expect(Object.keys(gml.rules)).toContain("syntax-error");
    expect(gml.ruleIdsByCode["GM1000"]).toBe("gml/no-break-outside-loop");
  });

  it("reports checks through ESLint with locations", () => {
    const messages = lint("a = 1;\nbreak;", { "gml/no-break-outside-loop": "error" });
    expect(messages.map((m) => [m.ruleId, m.line, m.column, m.message])).toEqual([
      ["gml/no-break-outside-loop", 2, 1, "No enclosing loop from which to break."],
    ]);
  });

  it("reports syntax errors via gml/syntax-error", () => {
    const messages = lint("a = ;", { "gml/syntax-error": "error" });
    expect(messages).toHaveLength(1);
    expect(messages[0]!.ruleId).toBe("gml/syntax-error");
  });

  it("honours eslint-disable comments and Feather directives", () => {
    const rules = { "gml/no-break-outside-loop": "error", "gml/no-continue-outside-loop": "error" };
    expect(lint("// eslint-disable-next-line gml/no-break-outside-loop\nbreak;", rules)).toEqual([]);
    expect(lint("// Feather disable GM1001\ncontinue;", rules)).toEqual([]);
  });

  it("supports custom rules using the checker", () => {
    const custom = {
      meta: { type: "problem", schema: [] },
      create(context: never) {
        const { fc } = getParserServices(context);
        return {
          CallExpression(node: { callee: { type: string; name?: string } }) {
            if (node.callee.type === "Identifier") {
              const r = fc.resolve(node.callee as never);
              if (r?.kind === "global-function") (context as { report(d: object): void }).report({ node, message: `calls ${node.callee.name}` });
            }
          },
        };
      },
    };
    const messages = lint(
      "function helper() {}\nhelper();",
      { "local/calls": "error" },
      [{ files: ["**/*.gml"], plugins: { local: { rules: { calls: custom } } } }],
    );
    // Standalone files have no project, so `helper` is not a global script function.
    expect(messages).toEqual([]);
  });
});

describe(".yy files", () => {
  const sprite = `{\n  "$GMSprite":"v2",\n  "%Name":"BrokenDoor",\n  "frames":[{"name":"f1",},],\n  "name":"BrokenDoor",\n  "resourceType":"GMSprite",\n}`;
  const lintYY = (rules: Record<string, unknown>) =>
    new Linter({ configType: "flat" }).verify(
      sprite,
      [{ files: ["**/*.yy"], plugins: { gml: gml as never }, language: "gml/gml", rules: rules as never }],
      { filename: "sprites/BrokenDoor/BrokenDoor.yy" },
    );

  it("reports an asset's name in its .yy", () => {
    const messages = lintYY({ "gml/naming-convention": ["warn", { sprite: { prefix: "spr_" } }] });
    expect(messages.map((m) => [m.line, m.column, m.endColumn, m.message])).toEqual([
      [5, 11, 21, "Inconsistent naming. Recommended name is 'spr_BrokenDoor'."],
    ]);
  });

  it("checks nothing unless an asset kind is configured", () => {
    expect(lintYY(gml.configs.all.rules)).toEqual([]);
    expect(gml.configs.all.files).toEqual(["**/*.gml"]);
  });
});

describe("assetFolderIgnores", () => {
  let tmp: string;
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(tmp, rel)), { recursive: true });
    writeFileSync(join(tmp, rel), text);
  };
  const resource = (type: string, name: string, folder: string) =>
    JSON.stringify({ resourceType: type, name, parent: { name: folder, path: `folders/${folder}.yy` }, eventList: [] });

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), "gml-ignores-"));
    const resources = [
      ["spr_kept", "sprites"],
      ["sLib", "sprites"],
      ["obj_kept", "objects"],
      ["oLib", "objects"],
      ["Inputs", "scripts"],
      ["InputX", "scripts"],
      ["InputXYNewest", "scripts"],
      ["LibOurs", "scripts"],
      ["Lib", "scripts"],
      ["LibYours", "scripts"],
    ];
    write("Game/Game.yyp", JSON.stringify({ resources: resources.map(([name, dir]) => ({ id: { name, path: `${dir}/${name}/${name}.yy` } })) }));
    for (const name of ["Inputs", "LibOurs"]) write(`Game/scripts/${name}/${name}.yy`, resource("GMScript", name, "Scripts"));
    for (const name of ["InputX", "InputXYNewest", "Lib", "LibYours"]) write(`Game/scripts/${name}/${name}.yy`, resource("GMScript", name, "Extensions/Lib"));
    write("Game/sprites/spr_kept/spr_kept.yy", resource("GMSprite", "spr_kept", "Sprites"));
    write("Game/sprites/sLib/sLib.yy", resource("GMSprite", "sLib", "Extensions/Lib"));
    write("Game/objects/obj_kept/obj_kept.yy", resource("GMObject", "obj_kept", "Objects"));
    write("Game/objects/oLib/oLib.yy", resource("GMObject", "oLib", "Extensions/Lib"));
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("ignores every resource in the folders, with or without GML", () => {
    expect(assetFolderIgnores("Game", ["Extensions/**"], tmp).filter((g) => !g.includes("/scripts/")).sort()).toEqual([
      "Game/objects/oL*/**",
      "Game/sprites/sL*/**",
    ]);
  });

  it("covers names that start with another ignored name", () => {
    expect(assetFolderIgnores("Game", ["Extensions/**"], tmp).filter((g) => g.includes("/scripts/")).sort()).toEqual([
      "Game/scripts/InputX*/**",
      "Game/scripts/Lib/**",
      "Game/scripts/LibY*/**",
    ]);
  });
});
