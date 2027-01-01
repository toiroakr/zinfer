import * as compiler from "@zinfer-monorepo/core";
import { SourceFile, Node, CallExpression } from "@zinfer-monorepo/core";

/**
 * Information about a schema reference within another schema.
 */
export interface SchemaReferenceInfo {
  /** The field path where the reference occurs (e.g., "output", "input") */
  fieldPath: string;
  /** The referenced schema name */
  refSchema: string;
  /** Whether wrapped in z.array() */
  isArray: boolean;
  /** Whether wrapped in z.record() */
  isRecord: boolean;
  /** Whether optional */
  isOptional: boolean;
  /** Whether the value type includes `null` */
  isNullable: boolean;
}

/**
 * Information about union member references.
 */
export interface UnionReferenceInfo {
  /** The referenced schema names (members of the union) */
  memberSchemas: string[];
  /** Whether the union also contains members that are not named schema references */
  hasInlineMembers: boolean;
  /**
   * Every member in source order, with `null` for one that is not a named schema
   * reference. Undefined when a spread hides how many members there are.
   */
  orderedMembers?: (string | null)[];
  /** Whether this is a discriminated union */
  isDiscriminated: boolean;
  /** The discriminator key for discriminated unions */
  discriminatorKey?: string;
}

/**
 * Map of schema name to its references to other schemas.
 */
export type SchemaReferenceMap = Map<string, SchemaReferenceInfo[]>;

/**
 * Map of schema name to its union member references.
 */
export type UnionReferenceMap = Map<string, UnionReferenceInfo>;

/**
 * Analyzes schema references to detect cross-schema dependencies.
 */
export class SchemaReferenceAnalyzer {
  private static readonly OBJECT_BUILDERS = new Set(["object", "strictObject", "looseObject"]);
  /**
   * Zod methods that return `this` without changing the schema's input/output
   * types. References wrapped in these calls are still references to the same
   * schema, so they are unwrapped transparently during analysis.
   */
  private static readonly TYPE_PRESERVING_METHODS = new Set([
    "describe",
    "meta",
    "superRefine",
    "check",
  ]);
  /**
   * Zod methods that build an object schema from the one they are called on
   * and an object-literal shape whose fields replace the original's.
   */
  private static readonly EXTENDING_METHODS = new Set(["extend", "safeExtend"]);
  /**
   * Analyzes a source file to find all schema references and union references in a single pass.
   */
  analyzeAllReferences(
    sourceFile: SourceFile,
    schemaNames: Set<string>,
  ): { references: SchemaReferenceMap; unionReferences: UnionReferenceMap } {
    const references: SchemaReferenceMap = new Map();
    const unionReferences: UnionReferenceMap = new Map();

    const statements = compiler.getVariableStatements(sourceFile);
    for (const stmt of statements) {
      for (const decl of compiler.getDeclarations(stmt)) {
        const schemaName = compiler.getName(decl);
        if (!schemaNames.has(schemaName)) continue;

        const init = decl.initializer;
        if (!init) continue;

        const refs = this.findSchemaReferences(init, schemaNames, schemaName);
        if (refs.length > 0) {
          references.set(schemaName, refs);
        }

        const unionRef = this.findUnionReference(init, schemaNames, schemaName);
        if (unionRef) {
          unionReferences.set(schemaName, unionRef);
        }
      }
    }

    return { references, unionReferences };
  }

  /**
   * Finds union references in a schema definition.
   */
  private findUnionReference(
    node: Node,
    schemaNames: Set<string>,
    currentSchema: string,
  ): UnionReferenceInfo | undefined {
    // Unwrap type-preserving wrappers like z.union([...]).describe("...")
    let current = node;
    while (Node.isCallExpression(current)) {
      const callee = current.expression;
      if (
        !Node.isPropertyAccessExpression(callee) ||
        !SchemaReferenceAnalyzer.TYPE_PRESERVING_METHODS.has(compiler.getName(callee))
      ) {
        break;
      }
      current = callee.expression;
    }

    // Check if this is a z.discriminatedUnion() or z.union() call
    if (!Node.isCallExpression(current)) {
      return undefined;
    }

    const expr = current.expression;
    if (!Node.isPropertyAccessExpression(expr)) {
      return undefined;
    }

    const obj = expr.expression;
    const method = compiler.getName(expr);

    if (!Node.isIdentifier(obj) || obj.getText() !== "z") {
      return undefined;
    }

    if (method === "discriminatedUnion") {
      return this.parseDiscriminatedUnion(current, schemaNames, currentSchema);
    }

    if (method === "union") {
      return this.parseUnion(current, schemaNames, currentSchema);
    }

    return undefined;
  }

  /**
   * Parses a z.discriminatedUnion() call.
   */
  private parseDiscriminatedUnion(
    node: CallExpression,
    schemaNames: Set<string>,
    currentSchema: string,
  ): UnionReferenceInfo | undefined {
    const args = node.arguments;
    if (args.length < 2) {
      return undefined;
    }

    // First arg is the discriminator key
    const discriminatorArg = args[0];
    let discriminatorKey: string | undefined;
    if (Node.isStringLiteral(discriminatorArg)) {
      discriminatorKey = compiler.getLiteralText(discriminatorArg);
    }

    // Second arg is the array of schemas
    const schemasArg = args[1];
    const { memberSchemas, hasInlineMembers, orderedMembers } = this.extractSchemaArrayMembers(
      schemasArg,
      schemaNames,
      currentSchema,
    );

    if (memberSchemas.length === 0) {
      return undefined;
    }

    return {
      memberSchemas,
      hasInlineMembers,
      orderedMembers,
      isDiscriminated: true,
      discriminatorKey,
    };
  }

  /**
   * Parses a z.union() call.
   */
  private parseUnion(
    node: CallExpression,
    schemaNames: Set<string>,
    currentSchema: string,
  ): UnionReferenceInfo | undefined {
    const args = node.arguments;
    if (args.length < 1) {
      return undefined;
    }

    // First arg is the array of schemas
    const schemasArg = args[0];
    const { memberSchemas, hasInlineMembers, orderedMembers } = this.extractSchemaArrayMembers(
      schemasArg,
      schemaNames,
      currentSchema,
    );

    if (memberSchemas.length === 0) {
      return undefined;
    }

    return {
      memberSchemas,
      hasInlineMembers,
      orderedMembers,
      isDiscriminated: false,
    };
  }

  /**
   * Extracts schema names from an array expression.
   */
  private extractSchemaArrayMembers(
    node: Node,
    schemaNames: Set<string>,
    currentSchema: string,
  ): Pick<UnionReferenceInfo, "memberSchemas" | "hasInlineMembers" | "orderedMembers"> {
    if (!Node.isArrayLiteralExpression(node)) {
      return { memberSchemas: [], hasInlineMembers: true };
    }

    const members: string[] = [];
    const orderedMembers: (string | null)[] = [];
    let hasSpread = false;
    let hasInlineMembers = false;
    for (const element of node.elements) {
      if (Node.isIdentifier(element)) {
        const name = element.getText();
        if (schemaNames.has(name) && name !== currentSchema) {
          members.push(name);
          orderedMembers.push(name);
          continue;
        }
      }
      hasInlineMembers = true;
      orderedMembers.push(null);
      if (Node.isSpreadElement(element)) hasSpread = true;
    }

    return {
      memberSchemas: members,
      hasInlineMembers,
      ...(hasSpread ? {} : { orderedMembers }),
    };
  }

  /**
   * Finds all references to other schemas within a schema definition.
   */
  private findSchemaReferences(
    node: Node,
    schemaNames: Set<string>,
    currentSchema: string,
  ): SchemaReferenceInfo[] {
    const refs: SchemaReferenceInfo[] = [];

    const chain = this.parseShapeChain(node);
    const shapeRefs = chain
      ? this.findShapeReferences(node, schemaNames, currentSchema, new Set())
      : undefined;
    if (shapeRefs) {
      refs.push(
        ...[...shapeRefs.values()].filter((ref): ref is SchemaReferenceInfo => ref !== null),
      );
    }

    // Find Zod object calls
    const objectCalls = this.findZodObjectCalls(node);

    for (const objectCall of objectCalls) {
      // The chain's own z.object() is already covered by shapeRefs, with the
      // fields an extending call redeclares replaced.
      if (shapeRefs && objectCall === chain?.root) continue;
      const args = objectCall.arguments;
      if (args.length === 0) continue;

      const objectLiteral = args[0];
      if (!Node.isObjectLiteralExpression(objectLiteral)) continue;

      const fields = this.findObjectLiteralReferences(
        objectLiteral,
        schemaNames,
        currentSchema,
        new Set(),
      );
      refs.push(...[...fields.values()].filter((ref): ref is SchemaReferenceInfo => ref !== null));
    }

    return refs;
  }

  /**
   * Finds schema references in an object shape, including same-file object-literal spreads.
   * Later properties override earlier spread entries, matching JavaScript object semantics.
   */
  private findObjectLiteralReferences(
    objectLiteral: Node,
    schemaNames: Set<string>,
    currentSchema: string,
    visitedShapes: Set<string>,
  ): Map<string, SchemaReferenceInfo | null> {
    if (!Node.isObjectLiteralExpression(objectLiteral)) {
      return new Map();
    }

    const refsByField = new Map<string, SchemaReferenceInfo | null>();

    for (const prop of objectLiteral.properties) {
      if (Node.isSpreadAssignment(prop)) {
        const expression = prop.expression;
        if (
          Node.isPropertyAccessExpression(expression) &&
          compiler.getName(expression) === "shape"
        ) {
          const shapeRefs = this.findShapeReferences(
            expression.expression,
            schemaNames,
            currentSchema,
            visitedShapes,
          );
          if (!shapeRefs) {
            refsByField.clear();
            continue;
          }
          for (const [fieldName, ref] of shapeRefs) {
            refsByField.set(fieldName, ref);
          }
          continue;
        }
        if (!Node.isIdentifier(expression)) {
          refsByField.clear();
          continue;
        }

        const declaration = compiler.getVariableDeclaration(
          objectLiteral.getSourceFile(),
          expression.getText(),
        );
        const initializer =
          declaration?.initializer && this.unwrapExpression(declaration.initializer);
        if (!declaration || !initializer || !Node.isObjectLiteralExpression(initializer)) {
          refsByField.clear();
          continue;
        }

        const shapeId = `${compiler.getFilePath(declaration.getSourceFile())}:${declaration.getStart()}`;
        if (visitedShapes.has(shapeId)) continue;

        const nextVisitedShapes = new Set(visitedShapes);
        nextVisitedShapes.add(shapeId);
        for (const [fieldName, ref] of this.findObjectLiteralReferences(
          initializer,
          schemaNames,
          currentSchema,
          nextVisitedShapes,
        )) {
          refsByField.set(fieldName, ref);
        }
        continue;
      }

      if (!Node.isPropertyAssignment(prop)) continue;

      const fieldName = compiler.getName(prop);
      const initializer = prop.initializer;
      if (!initializer) continue;

      const refInfo = this.analyzeFieldValue(initializer, fieldName, schemaNames, currentSchema);
      refsByField.set(fieldName, refInfo);
    }

    return refsByField;
  }

  /**
   * Splits an object schema expression into the schema it starts from and the
   * shapes extending calls add on top of it, innermost first: `Base.extend(a)
   * .describe("...").extend(b)` starts from `Base` and adds `a`, then `b`.
   * Returns undefined when a call in the chain may change the schema's fields.
   */
  private parseShapeChain(node: Node): { root: Node; extensions: Node[] } | undefined {
    const extensions: Node[] = [];
    let current = this.unwrapExpression(node);
    while (Node.isCallExpression(current) && !this.isZodObjectCall(current)) {
      const callee = current.expression;
      if (!Node.isPropertyAccessExpression(callee)) return undefined;
      const method = compiler.getName(callee);
      if (SchemaReferenceAnalyzer.EXTENDING_METHODS.has(method)) {
        const [shape] = current.arguments;
        if (!shape) return undefined;
        extensions.unshift(shape);
      } else if (!SchemaReferenceAnalyzer.TYPE_PRESERVING_METHODS.has(method)) {
        return undefined;
      }
      current = this.unwrapExpression(callee.expression);
    }
    return { root: current, extensions };
  }

  /**
   * Finds the references in the top-level fields of an object schema
   * expression, following a chain that starts from a same-file schema to that
   * schema's own shape. Returns undefined when the fields cannot be determined.
   */
  private findShapeReferences(
    node: Node,
    schemaNames: Set<string>,
    currentSchema: string,
    visitedShapes: Set<string>,
  ): Map<string, SchemaReferenceInfo | null> | undefined {
    const chain = this.parseShapeChain(node);
    if (!chain) return undefined;

    let refsByField: Map<string, SchemaReferenceInfo | null> | undefined;
    const { root } = chain;
    if (Node.isCallExpression(root)) {
      const [shape] = root.arguments;
      if (!shape || !Node.isObjectLiteralExpression(shape)) return undefined;
      refsByField = this.findObjectLiteralReferences(
        shape,
        schemaNames,
        currentSchema,
        visitedShapes,
      );
    } else if (Node.isIdentifier(root)) {
      const declaration = compiler.getVariableDeclaration(root.getSourceFile(), root.getText());
      const initializer = declaration?.initializer;
      if (!declaration || !initializer) return undefined;
      const shapeId = `${compiler.getFilePath(declaration.getSourceFile())}:${declaration.getStart()}`;
      if (visitedShapes.has(shapeId)) return undefined;
      refsByField = this.findShapeReferences(
        initializer,
        schemaNames,
        currentSchema,
        new Set([...visitedShapes, shapeId]),
      );
    }
    if (!refsByField) return undefined;

    for (const shape of chain.extensions) {
      if (!Node.isObjectLiteralExpression(shape)) return undefined;
      for (const [fieldName, ref] of this.findObjectLiteralReferences(
        shape,
        schemaNames,
        currentSchema,
        visitedShapes,
      )) {
        refsByField.set(fieldName, ref);
      }
    }
    return refsByField;
  }

  /**
   * Strips parentheses and type assertions, which leave the schema unchanged.
   */
  private unwrapExpression(node: Node): Node {
    let current = node;
    while (
      Node.isAsExpression(current) ||
      Node.isSatisfiesExpression(current) ||
      Node.isParenthesizedExpression(current) ||
      Node.isTypeAssertion(current)
    ) {
      current = current.expression;
    }
    return current;
  }

  /**
   * Checks whether a call is a Zod object builder such as `z.object(...)`.
   */
  private isZodObjectCall(node: CallExpression): boolean {
    const expr = node.expression;
    return (
      Node.isPropertyAccessExpression(expr) &&
      Node.isIdentifier(expr.expression) &&
      expr.expression.getText() === "z" &&
      SchemaReferenceAnalyzer.OBJECT_BUILDERS.has(compiler.getName(expr))
    );
  }

  /**
   * Finds all Zod object calls in a node (including the node itself).
   */
  private findZodObjectCalls(node: Node): CallExpression[] {
    const calls: CallExpression[] = [];

    // Check the node itself
    const checkNode = (n: Node) => {
      if (Node.isCallExpression(n) && this.isZodObjectCall(n)) {
        calls.push(n);
      }
    };

    checkNode(node);
    compiler.forEachDescendant(node, checkNode);

    return calls;
  }

  /**
   * Analyzes a field value to detect schema references.
   */
  private analyzeFieldValue(
    node: Node,
    fieldPath: string,
    schemaNames: Set<string>,
    currentSchema: string,
  ): SchemaReferenceInfo | null {
    let isArray = false;
    let isRecord = false;
    let isOptional = false;
    let isNullable = false;
    let refSchema: string | null = null;

    // Unwrap method chains
    let current = node;
    while (Node.isCallExpression(current)) {
      const expr = current.expression;

      if (Node.isPropertyAccessExpression(expr)) {
        const method = compiler.getName(expr);
        const base = expr.expression;

        if (method === "optional" || method === "nullable") {
          // Below an array this widens the element, which has no place to go
          // next to the named reference, so leave it inlined.
          if (isArray) return null;
          if (method === "optional") isOptional = true;
          else isNullable = true;
          current = base;
          continue;
        }

        if (SchemaReferenceAnalyzer.TYPE_PRESERVING_METHODS.has(method)) {
          current = base;
          continue;
        }

        if (method === "array") {
          if (Node.isIdentifier(base) && base.getText() === "z") {
            // z.array(SchemaName)
            const args = current.arguments;
            if (args.length > 0 && Node.isIdentifier(args[0])) {
              const name = args[0].getText();
              if (schemaNames.has(name) && name !== currentSchema) {
                isArray = true;
                refSchema = name;
                break;
              }
            }
            return null;
          }
          // Nested arrays have no place to put the named reference either.
          if (isArray) return null;
          isArray = true;
          current = base;
          continue;
        }

        if (method === "record" && Node.isIdentifier(base) && base.getText() === "z") {
          // z.record(key, SchemaName)
          const args = current.arguments;
          if (args.length >= 2 && Node.isIdentifier(args[1])) {
            const name = args[1].getText();
            if (schemaNames.has(name) && name !== currentSchema) {
              isRecord = true;
              refSchema = name;
              break;
            }
          }
        }
      }

      break;
    }

    // Check if current is a direct identifier reference
    if (!refSchema && Node.isIdentifier(current)) {
      const name = current.getText();
      if (schemaNames.has(name) && name !== currentSchema) {
        refSchema = name;
      }
    }

    if (!refSchema) {
      return null;
    }

    return {
      fieldPath,
      refSchema,
      isArray,
      isRecord,
      isOptional,
      isNullable,
    };
  }
}
