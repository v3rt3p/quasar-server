/* eslint-disable unicorn/prevent-abbreviations */
export type DivCustomProps<Name extends string, Properties extends object = JsonObject> =
  { custom_props?: Properties; custom_type: Name; }
/** Encoded expression or interpolation. The device parses the expression at runtime. */
export type DivExpression = `${string}@{${string}}${string}`

export type DivExtensionParams<Id extends string, Parameters_ extends object = JsonObject> =
  { id: Id; is_enabled?: never; params?: Parameters_; }
/** A template may leave required properties to its callers or bind them with `$property`. */
export type DivTemplateFields<T> = T extends readonly (infer Item)[]
  ? ReadonlyArray<DivTemplateFields<Item>>
  : T extends object
    ? { [K in keyof T as K extends 'type' ? K : never]: T[K] }
      & { [K in keyof T as K extends 'type' ? never : K]?: DivTemplateFields<T[K]> }
      & { [K in keyof T as K extends string ? K extends 'type' ? never : `$${K}` : never]?: string }
    : T

/** `type` selects a template; the remaining keys are its caller-supplied arguments. */
export type DivTemplateInstance<Name extends string> = JsonObject & { type: Name }

export type DivValue<T> = DivExpression | T

export interface JsonObject {
  readonly [key: string]: JsonValue | undefined;
}

export type JsonValue = boolean | JsonObject | null | number | readonly JsonValue[] | string
