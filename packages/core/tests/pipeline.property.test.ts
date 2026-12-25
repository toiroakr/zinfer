import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FileResolver } from "../src/file-resolver.js";
import { NameMapper, createNameMapper } from "../src/name-mapper.js";
import { disambiguateOptionalValueFlag } from "../src/cli-runner.js";
import { isEscaped, isGenericMethodName, replaceBareTypeName } from "../src/text-scan.js";

const identifier = fc
  .array(fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz"), { minLength: 1, maxLength: 15 })
  .map((chars) => `Type_${chars.join("")}`);

describe("generation pipeline properties", () => {
  it("preserves placeholder-looking filenames and replacement metacharacters literally", () => {
    const fragment = fc.oneof(
      fc.string({ maxLength: 20 }),
      fc.constantFrom("[dir]", "[ext]", "$&", "$1", "$$", "$`", "$'"),
    );
    fc.assert(
      fc.property(fragment, fragment, (name, dir) => {
        const resolver = new FileResolver();
        expect(resolver.applyPattern("[name]-[dir]-[name][ext]", { name, dir, ext: ".ts" })).toBe(
          `${name}-${dir}-${name}.ts`,
        );
      }),
      {
        numRuns: 300,
        examples: [
          ["[dir]", "folder"],
          ["name", "[ext]"],
        ],
      },
    );
  });

  it("distinguishes own custom mappings from inherited object properties", () => {
    fc.assert(
      fc.property(
        fc.oneof(identifier, fc.constantFrom("constructor", "toString", "valueOf", "__proto__")),
        (name) => {
          expect(new NameMapper({ customMap: {} }).map(name)).toEqual({
            originalName: name,
            inputName: `${name}Input`,
            outputName: `${name}Output`,
            unifiedName: name,
          });
          expect(
            new NameMapper({ customMap: Object.fromEntries([[name, "Custom"]]) }).map(name),
          ).toEqual({
            originalName: name,
            inputName: "CustomInput",
            outputName: "CustomOutput",
            unifiedName: "Custom",
          });
        },
      ),
      { numRuns: 300, examples: [["constructor"], ["__proto__"], ["toString"]] },
    );
  });

  it("applies custom mappings before suffix stripping and keeps callback mappings equivalent", () => {
    fc.assert(
      fc.property(
        identifier,
        identifier,
        fc.string(),
        fc.string(),
        (base, custom, inputSuffix, outputSuffix) => {
          const name = `${base}Schema`;
          const options = {
            removeSuffix: "Schema",
            inputSuffix,
            outputSuffix,
            customMap: { [name]: custom },
          };
          const expected = {
            originalName: name,
            inputName: custom + inputSuffix,
            outputName: custom + outputSuffix,
            unifiedName: custom,
          };
          const mapper = new NameMapper(options);
          expect(mapper.map(name)).toEqual(expected);
          expect(mapper.createMapFunction()(name)).toEqual(expected);
          expect(createNameMapper(options)(name)).toEqual(expected);
          expect(new NameMapper({ removeSuffix: "Schema" }).map(name).unifiedName).toBe(base);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("keeps every argument after -- untouched while disambiguating preceding flags", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("--mode", "input.ts", "json", "ts", "--other"), { maxLength: 30 }),
        fc.array(fc.string(), { maxLength: 20 }),
        (before, rest) => {
          const argv = [...before, "--", ...rest];
          const result = disambiguateOptionalValueFlag(argv, "--mode", ["json", "ts"]);
          expect(result.slice(result.indexOf("--"))).toEqual(["--", ...rest]);
          expect(disambiguateOptionalValueFlag(result, "--mode", ["json", "ts"])).toEqual(result);
          expect(argv).toEqual([...before, "--", ...rest]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("recognizes escaped quotes by backslash parity at arbitrary offsets", () => {
    fc.assert(
      fc.property(identifier, fc.integer({ min: 0, max: 100 }), (prefix, count) => {
        const value = prefix + "\\".repeat(count) + '"tail';
        expect(isEscaped(value, prefix.length + count)).toBe(count % 2 === 1);
      }),
      { numRuns: 300 },
    );
  });

  it("distinguishes generic method declarations from generic references with nested literal types", () => {
    fc.assert(
      fc.property(
        identifier,
        fc.string(),
        fc.integer({ min: 1, max: 8 }),
        (name, literal, depth) => {
          const nested = "Array<".repeat(depth) + JSON.stringify(literal) + ">".repeat(depth);
          const method = `${name}<T extends (x: ${nested}) => void>(value: T): ${name}`;
          expect(isGenericMethodName(method, name.length)).toBe(true);
          expect(replaceBareTypeName(method, name, "Replacement")).toBe(
            method.slice(0, -name.length) + "Replacement",
          );
          const reference = `${name}<${nested}>`;
          expect(isGenericMethodName(reference, name.length)).toBe(false);
          expect(replaceBareTypeName(reference, name, "Replacement")).toBe(
            `Replacement<${nested}>`,
          );
        },
      ),
      { numRuns: 300 },
    );
  });
});
