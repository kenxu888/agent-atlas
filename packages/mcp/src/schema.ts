export class InvalidParams extends Error {}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type Schema =
  | { type: "integer"; minimum: number; maximum: number }
  | { type: "boolean" }
  | { type: "string"; enum?: readonly string[]; pattern?: string; description?: string }
  | { type: "array"; items: Schema; minItems?: number }
  | ObjectSchema;

export interface ObjectSchema {
  type: "object";
  properties: Record<string, Schema>;
  required: string[];
  additionalProperties: false;
  oneOf?: { required: string[] }[];
}

export function object(properties: Record<string, Schema>, required: string[] = []): ObjectSchema {
  return { type: "object", properties, required, additionalProperties: false };
}

// Validate the same subset of JSON Schema that we advertise via tools/list.
export function validate(schema: Schema, value: unknown, field = "arguments"): void {
  switch (schema.type) {
    case "boolean":
      if (typeof value === "boolean") return;
      break;
    case "integer":
      if (typeof value === "number" && Number.isInteger(value) &&
          value >= schema.minimum && value <= schema.maximum) return;
      break;
    case "string":
      if (typeof value === "string" && (!schema.enum || schema.enum.includes(value)) &&
          (!schema.pattern || new RegExp(schema.pattern).test(value))) return;
      break;
    case "array":
      if (Array.isArray(value) && value.length >= (schema.minItems ?? 0)) {
        value.forEach((item, index) => validate(schema.items, item, field + "[" + index + "]"));
        return;
      }
      break;
    case "object":
      if (!isObject(value)) break;
      for (const key of schema.required) {
        if (!Object.hasOwn(value, key)) throw new InvalidParams(field + "." + key + " is required");
      }
      if (schema.oneOf &&
          schema.oneOf.filter(group => group.required.every(k => Object.hasOwn(value, k))).length !== 1) {
        throw new InvalidParams("Provide exactly one of files or workspaceDir");
      }
      for (const [key, item] of Object.entries(value)) {
        if (!Object.hasOwn(schema.properties, key)) throw new InvalidParams("Unknown field in " + field);
        validate(schema.properties[key]!, item, field + "." + key);
      }
      return;
  }
  throw new InvalidParams("Invalid " + field);
}
