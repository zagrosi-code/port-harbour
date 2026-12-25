/** What a value from outside holds by name. Nothing is known of what that is. */
export type Fields = Record<string, unknown>;

/** Whether a value can have fields. A list has none. */
export function hasFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The fields of a value, or none. */
export function fields(value: unknown): Fields {
  return hasFields(value) ? value : {};
}

export function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}
