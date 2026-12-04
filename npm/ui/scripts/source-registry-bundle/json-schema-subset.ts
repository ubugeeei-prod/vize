/**
 * Minimal JSON Schema (2020-12 subset) validator used by the registry tests.
 *
 * Supports exactly the keywords `vize-lib-registry.schema.json` uses, and
 * reports any other keyword as an error so the schema cannot silently grow
 * constraints the tests would ignore.
 */

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

const supportedKeywords = new Set([
  "$schema",
  "$id",
  "$defs",
  "$ref",
  "title",
  "description",
  "type",
  "const",
  "enum",
  "pattern",
  "minLength",
  "minimum",
  "minItems",
  "required",
  "additionalProperties",
  "properties",
  "items",
  "allOf",
  "if",
  "then",
  "else",
  "not",
  "maxItems",
  "uniqueItems",
]);

function isObject(value: Json | undefined): value is { readonly [key: string]: Json } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function typeMatches(type: Json, value: Json): boolean {
  switch (type) {
    case "object":
      return isObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number";
    case "boolean":
      return typeof value === "boolean";
    default:
      return false;
  }
}

function resolveRef(root: Json, ref: string): Json {
  if (!ref.startsWith("#/")) throw new Error(`unsupported $ref ${ref}`);
  let current: Json | undefined = root;
  for (const segment of ref.slice(2).split("/")) {
    current = isObject(current) ? current[segment] : undefined;
  }
  if (current === undefined) throw new Error(`unresolved $ref ${ref}`);
  return current;
}

function sameJson(left: Json, right: Json): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length && left.every((value, index) => sameJson(value, right[index]!))
    );
  if (isObject(left) && isObject(right)) {
    const keys = Object.keys(left);
    return (
      keys.length === Object.keys(right).length &&
      keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key]!, right[key]!))
    );
  }
  return false;
}

/** Check every schema branch, including conditions a particular fixture does not visit. */
function supportedSchema(schema: Json, at: string, errors: string[]): void {
  if (!isObject(schema)) return;
  for (const keyword of Object.keys(schema))
    if (!supportedKeywords.has(keyword))
      errors.push(`${at}: unsupported schema keyword ${keyword}`);
  for (const map of ["$defs", "properties"]) {
    const children = schema[map];
    if (isObject(children))
      for (const [name, child] of Object.entries(children))
        supportedSchema(child, `${at}.${map}.${name}`, errors);
  }
  for (const key of ["items", "additionalProperties", "if", "then", "else", "not"]) {
    if (schema[key] !== undefined) supportedSchema(schema[key]!, `${at}.${key}`, errors);
  }
  const all = schema["allOf"];
  if (Array.isArray(all))
    all.forEach((child, index) => supportedSchema(child, `${at}.allOf[${index}]`, errors));
}

function validateNode(root: Json, schema: Json, value: Json, at: string, errors: string[]): void {
  if (schema === false) {
    errors.push(`${at}: rejected by false schema`);
    return;
  }
  if (!isObject(schema)) return;
  const all = schema["allOf"];
  if (Array.isArray(all)) for (const child of all) validateNode(root, child, value, at, errors);
  if (schema["if"] !== undefined) {
    const condition: string[] = [];
    validateNode(root, schema["if"]!, value, at, condition);
    const branch = condition.length === 0 ? schema["then"] : schema["else"];
    if (branch !== undefined) validateNode(root, branch, value, at, errors);
  }
  if (schema["not"] !== undefined) {
    const forbidden: string[] = [];
    validateNode(root, schema["not"]!, value, at, forbidden);
    if (forbidden.length === 0) errors.push(`${at}: matches a forbidden schema`);
  }
  const ref = schema["$ref"];
  if (typeof ref === "string") validateNode(root, resolveRef(root, ref), value, at, errors);
  const type = schema["type"];
  if (type !== undefined && !typeMatches(type, value)) {
    errors.push(`${at}: expected ${JSON.stringify(type)}`);
    return;
  }
  if ("const" in schema && !sameJson(schema["const"]!, value)) {
    errors.push(`${at}: expected const ${JSON.stringify(schema["const"])}`);
  }
  const enumValues = schema["enum"];
  if (Array.isArray(enumValues) && !enumValues.some((candidate) => sameJson(candidate, value))) {
    errors.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(enumValues)}`);
  }
  if (typeof value === "string") {
    const pattern = schema["pattern"];
    if (typeof pattern === "string" && !new RegExp(pattern, "u").test(value)) {
      errors.push(`${at}: ${JSON.stringify(value)} does not match ${pattern}`);
    }
    const minLength = schema["minLength"];
    if (typeof minLength === "number" && value.length < minLength) errors.push(`${at}: too short`);
  }
  const minimum = schema["minimum"];
  if (typeof value === "number" && typeof minimum === "number" && value < minimum) {
    errors.push(`${at}: below minimum ${minimum}`);
  }
  if (Array.isArray(value)) {
    const minItems = schema["minItems"];
    if (typeof minItems === "number" && value.length < minItems)
      errors.push(`${at}: too few items`);
    const maxItems = schema["maxItems"];
    if (typeof maxItems === "number" && value.length > maxItems)
      errors.push(`${at}: too many items`);
    if (
      schema["uniqueItems"] === true &&
      value.some((item, index) => value.slice(0, index).some((other) => sameJson(item, other)))
    )
      errors.push(`${at}: duplicate items`);
    const items = schema["items"];
    if (items !== undefined) {
      value.forEach((item, index) => validateNode(root, items, item, `${at}[${index}]`, errors));
    }
  }
  if (isObject(value)) {
    const required = schema["required"];
    if (Array.isArray(required)) {
      for (const key of required) {
        if (typeof key === "string" && !(key in value)) errors.push(`${at}: missing ${key}`);
      }
    }
    const properties = isObject(schema["properties"]) ? schema["properties"] : {};
    for (const [key, child] of Object.entries(value)) {
      const childSchema = properties[key];
      if (childSchema !== undefined) validateNode(root, childSchema, child, `${at}.${key}`, errors);
      else if (schema["additionalProperties"] === false) errors.push(`${at}: unexpected ${key}`);
    }
  }
}

/** Validate `value` against `schema`; returns human-readable errors (empty when valid). */
export function validateJsonSchemaSubset(schema: unknown, value: unknown): readonly string[] {
  const errors: string[] = [];
  const rootSchema = JSON.parse(JSON.stringify(schema)) as Json;
  const rootValue = JSON.parse(JSON.stringify(value)) as Json;
  supportedSchema(rootSchema, "$schema", errors);
  if (errors.length) return errors;
  validateNode(rootSchema, rootSchema, rootValue, "$", errors);
  return errors;
}
