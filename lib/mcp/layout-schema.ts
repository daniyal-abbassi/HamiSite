import { z } from "zod";
import { layoutSchema } from "@/lib/site-layout/schema";

// Keep agent discovery tied to the same Zod 3 document used by the editor.
function jsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  if (schema instanceof z.ZodEffects) return jsonSchema(schema.innerType());
  if (schema instanceof z.ZodDefault) return { ...jsonSchema(schema._def.innerType), default: schema._def.defaultValue() };
  if (schema instanceof z.ZodOptional) return jsonSchema(schema.unwrap());
  if (schema instanceof z.ZodNullable) return { anyOf: [jsonSchema(schema.unwrap()), { type: "null" }] };
  if (schema instanceof z.ZodObject) {
    const shape: z.ZodRawShape = schema.shape;
    return {
      type: "object", additionalProperties: false,
      properties: Object.fromEntries(Object.entries(shape).map(([key, value]) => [key, jsonSchema(value)])),
      required: Object.entries(shape).filter(([, value]) => !value.isOptional()).map(([key]) => key),
    };
  }
  if (schema instanceof z.ZodDiscriminatedUnion || schema instanceof z.ZodUnion) {
    return { anyOf: (schema.options as z.ZodTypeAny[]).map(jsonSchema) };
  }
  if (schema instanceof z.ZodArray) {
    return { type: "array", items: jsonSchema(schema.element),
      ...(schema._def.minLength ? { minItems: schema._def.minLength.value } : {}),
      ...(schema._def.maxLength ? { maxItems: schema._def.maxLength.value } : {}),
    };
  }
  if (schema instanceof z.ZodString) {
    const result: Record<string, unknown> = { type: "string" };
    for (const check of schema._def.checks) {
      if (check.kind === "min") result.minLength = check.value;
      if (check.kind === "max") result.maxLength = check.value;
      if (check.kind === "regex") result.pattern = check.regex.source;
    }
    return result;
  }
  if (schema instanceof z.ZodNumber) {
    const result: Record<string, unknown> = { type: "number" };
    for (const check of schema._def.checks) {
      if (check.kind === "int") result.type = "integer";
      if (check.kind === "min") result[check.inclusive ? "minimum" : "exclusiveMinimum"] = check.value;
      if (check.kind === "max") result[check.inclusive ? "maximum" : "exclusiveMaximum"] = check.value;
    }
    return result;
  }
  if (schema instanceof z.ZodBoolean) return { type: "boolean" };
  if (schema instanceof z.ZodLiteral) return { const: schema.value };
  if (schema instanceof z.ZodEnum) return { type: "string", enum: schema.options };
  throw new Error("Unsupported managed-layout schema type");
}

export const layoutJsonSchema = jsonSchema(layoutSchema);
