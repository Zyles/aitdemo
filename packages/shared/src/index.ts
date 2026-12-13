/**
 * @aitdemo/shared: TypeBox schemas (plain JSON Schema), their static types, the one validation
 * entry point and pure domain logic shared by the backend and the frontend. Runtime-agnostic: no
 * Node-only or DOM-only APIs, no floating point maths.
 *
 * Validation API (details and the backend/frontend recipes: docs/ARCHITECTURE-NOTES.md,
 * "Schemas (TypeBox)"):
 *
 * - `validate(schema, value)` -> `Result<Static<T>, FieldErrors>`: normalizes (drops unknown
 *   properties, trims names and the login username), checks with the shared messages and the
 *   cross-field rules, and returns the normalized value or `fieldErrors`.
 * - `normalize(schema, value)`: only the normalization step.
 * - `parse` (throws `SchemaValidationError`) and `safeParse` (`{ success, data | error }`): for
 *   tests and scripts.
 * - `toFieldErrors(issues)`: `fieldErrors` from `validate` issues or TypeBox/Ajv errors.
 * - `messages`: every user-visible validation message, in one table.
 * - `configureAjv(ajv)`: only where Ajv compiles the shared schemas.
 * - Types: `Static<typeof schema>` (from `typebox`), and `Infer<typeof schema>` where optional
 *   properties must also accept `undefined`; every schema keeps its exported type name.
 */

export * from './constants.ts';
export * from './result.ts';
export * from './messages.ts';
export * from './money.ts';
export * from './dates.ts';
export * from './ids.ts';
export * from './validate.ts';
export {
  withRules,
  type Message,
  type Refinement,
  type RuleKeyword,
  type SchemaRulesInit,
} from './schema-rules.ts';
export * from './errors.ts';
export * from './ajv.ts';
export * from './points.ts';
export * from './seed-data.ts';

export * from './schemas/common.ts';
export * from './schemas/tiers.ts';
export * from './schemas/members.ts';
export * from './schemas/campaigns.ts';
export * from './schemas/transactions.ts';
export * from './schemas/points.ts';
export * from './schemas/auth.ts';
export * from './schemas/dashboard.ts';
