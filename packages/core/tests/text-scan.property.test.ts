import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { escapeRegExp, replaceBareTypeName, replaceBareTypeNames } from "../src/text-scan.js";

const identifier = fc
  .array(fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz"), { minLength: 1, maxLength: 20 })
  .map((chars) => `Type_${chars.join("")}`);
const literalText = fc.oneof(
  fc.string(),
  fc.constantFrom('"', "\\", "\\\\", "<>(){}:;", "日本語", "Type_Node"),
);

describe("type text properties", () => {
  it("escapes arbitrary text as a literal regular expression", () => {
    fc.assert(
      fc.property(literalText, literalText, fc.nat(), (text, candidate, offset) => {
        const expression = new RegExp(`^(?:${escapeRegExp(text)})(?![\\s\\S])`, "u");
        const index = offset % Math.max(text.length, 1);
        const replacement = text[index] === "x" ? "y" : "x";
        const changed = text.slice(0, index) + replacement + text.slice(index + 1);
        for (const value of [text, candidate, changed, text.slice(1), `${text}x`, `x${text}`]) {
          expect(expression.test(value)).toBe(value === text);
        }
      }),
      {
        numRuns: 300,
        examples: [
          [".", "x", 0],
          ["a|b", "a", 0],
          ["", "\n", 0],
        ],
      },
    );
  });

  it("rewrites type references while preserving quoted values, property keys and qualified names", () => {
    fc.assert(
      fc.property(identifier, literalText, (name, text) => {
        const literal = JSON.stringify(`${text}${name}${text}`);
        const source = `{ ${name}: ${literal}; method(): ${name}; qualified: Namespace.${name}; value: ${name}[] }`;
        const expected = `{ ${name}: ${literal}; method(): ${name}Input; qualified: Namespace.${name}; value: ${name}Input[] }`;
        expect(replaceBareTypeName(source, name, `${name}Input`)).toBe(expected);
      }),
      { numRuns: 300 },
    );
  });

  it("does not rewrite inside literals even when escaped quotes and backslashes precede a reference", () => {
    fc.assert(
      fc.property(identifier, fc.integer({ min: 0, max: 40 }), (name, count) => {
        const literal = JSON.stringify(`"${"\\".repeat(count)}${name}`);
        const source = `${literal} | ${name}`;
        expect(replaceBareTypeName(source, name, "Replacement")).toBe(`${literal} | Replacement`);
      }),
      { numRuns: 300 },
    );
  });

  it("applies overlapping replacement names simultaneously rather than cascading", () => {
    fc.assert(
      fc.property(identifier, (name) => {
        const next = `${name}Input`;
        const literal = JSON.stringify(`${name} ${next}`);
        const source = `${name} | ${next} | ${literal}`;
        const expected = `${next} | Final | ${literal}`;
        for (const entries of [
          [
            [name, next],
            [next, "Final"],
          ],
          [
            [next, "Final"],
            [name, next],
          ],
        ] as const) {
          expect(replaceBareTypeNames(source, new Map(entries))).toBe(expected);
        }
      }),
      { numRuns: 300 },
    );
  });
});
