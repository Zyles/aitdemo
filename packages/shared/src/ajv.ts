import { isValidDateString } from './dates.ts';

/**
 * The parts of an Ajv 8 instance `configureAjv` uses. Structural, so shared does not depend on
 * Ajv; a real `Ajv` instance fits.
 */
export interface AjvLike {
  getKeyword(keyword: string): unknown;
  addKeyword(keyword: string): unknown;
  addFormat(name: string, format: (value: string) => boolean): unknown;
}

/**
 * Makes an Ajv instance accept the shared schemas exactly as `validate` does. Only needed where
 * Ajv compiles them (the backend validates requests with `validate`, see
 * docs/ARCHITECTURE-NOTES.md "Schemas (TypeBox)"):
 *
 * - registers `example` as an annotation keyword: the schemas carry `example` for the Swagger
 *   UI, and Ajv's strict mode rejects unknown keywords;
 * - sets the `date` format (`YYYY-MM-DD`, a real calendar date) to `isValidDateString`, which
 *   also rejects year 0000 (ajv-formats accepts it).
 *
 * Fastify: `Fastify({ ajv: { onCreate: configureAjv } })` (`onCreate` runs after Fastify adds
 * ajv-formats, so the shared `date` wins). Returns the same instance.
 */
export function configureAjv<A extends AjvLike>(ajv: A): A {
  if (ajv.getKeyword('example') === false) {
    ajv.addKeyword('example');
  }
  ajv.addFormat('date', isValidDateString);
  return ajv;
}
