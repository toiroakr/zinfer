import { SyntaxKind, ts } from "../compiler.js";

/** A range of the mapped file, in UTF-16 code units. */
export interface Span {
  start: number;
  length: number;
}

/** A schema module a mapped file re-exports. */
export interface SchemaSource extends Span {
  /** Module specifier as written; the span covers it, quotes included. */
  specifier: string;
  /** Schemas picked by `export { A, B }`; undefined for `export *`. */
  names?: (Span & { name: string })[];
}

/** A problem with a mapped file, reported at a range of it. */
export class EntryFileError extends Error {
  constructor(
    message: string,
    readonly span: Span,
  ) {
    super(message);
  }
}

/**
 * Reads the schema modules a mapped file names, which it writes as TypeScript
 * re-exports: `export * from "./user.schema";` for every exported schema, or
 * `export { UserSchema } from "./user.schema";` for some of them.
 *
 * @throws EntryFileError if the file contains anything else, or nothing
 */
export function parseEntryFile(text: string): SchemaSource[] {
  const scanner = ts.createScanner(true, undefined, text);
  const span = (): Span => ({
    start: scanner.getTokenStart(),
    length: scanner.getTokenEnd() - scanner.getTokenStart(),
  });
  const expect = (matches: boolean): void => {
    if (matches) return;
    throw new EntryFileError(
      'Expected `export * from "./schemas"` or `export { UserSchema } from "./schemas"`',
      span(),
    );
  };

  const sources: SchemaSource[] = [];
  let token = scanner.scan();
  while (token !== SyntaxKind.EndOfFile) {
    if (token === SyntaxKind.SemicolonToken) {
      token = scanner.scan();
      continue;
    }
    expect(token === SyntaxKind.ExportKeyword);
    token = scanner.scan();
    if (token === SyntaxKind.TypeKeyword) token = scanner.scan();

    let names: SchemaSource["names"];
    if (token === SyntaxKind.OpenBraceToken) {
      names = [];
      token = scanner.scan();
      while (token !== SyntaxKind.CloseBraceToken) {
        expect(scanner.isIdentifier());
        names.push({ name: scanner.getTokenValue(), ...span() });
        token = scanner.scan();
        if (token === SyntaxKind.AsKeyword) {
          throw new EntryFileError(
            'Renaming with "as" is not supported; name the generated types with the "map" option',
            span(),
          );
        }
        if (token === SyntaxKind.CommaToken) token = scanner.scan();
        else expect(token === SyntaxKind.CloseBraceToken);
      }
    } else {
      expect(token === SyntaxKind.AsteriskToken);
    }
    token = scanner.scan();
    expect(token === SyntaxKind.FromKeyword);
    token = scanner.scan();
    expect(token === SyntaxKind.StringLiteral && !scanner.isUnterminated());
    sources.push({ specifier: scanner.getTokenValue(), names, ...span() });
    token = scanner.scan();
  }
  if (sources.length === 0) {
    throw new EntryFileError('This file names no schema module; add `export * from "./schemas"`', {
      start: 0,
      length: 0,
    });
  }
  return sources;
}
