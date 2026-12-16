import { Transaction } from "sequelize";
import { sequelize } from "../database/db";

/** Rows per INSERT statement: bounds statement size for large inputs. */
export const INSERT_ROWS_CHUNK = 1000;

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

function assertIdentifier(name: string): void {
  if (!IDENTIFIER.test(name)) throw new Error(`insertRows: invalid identifier "${name}"`);
}

/**
 * Inserts rows that share their columns with one multi-row INSERT per chunk of
 * INSERT_ROWS_CHUNK rows, in place of one INSERT per row.
 *
 * `table`, the column names (the keys of the rows), `sqlValues` and
 * `returning` come from code, never from input, and are checked to be plain
 * identifiers. Every value goes in as a replacement named `<column>_<row>`.
 * `sqlValues` adds columns whose value is a fixed SQL expression from a
 * constant list (NOW() only).
 *
 * Returns the RETURNING rows of all chunks. Postgres does not promise
 * RETURNING follows VALUES order, so callers key the rows (by meta id, for
 * example) instead of relying on position. No input rows, no query.
 */
export async function insertRows(
  table: string,
  rows: Record<string, unknown>[],
  options: {
    transaction?: Transaction | null;
    returning?: string[];
    sqlValues?: Record<string, "NOW()">;
    model?: any;
    chunkSize?: number;
  } = {},
): Promise<any[]> {
  if (rows.length === 0) return [];
  assertIdentifier(table);
  const columns = Object.keys(rows[0]);
  columns.forEach(assertIdentifier);
  for (const row of rows) {
    const keys = Object.keys(row);
    if (keys.length !== columns.length || keys.some((key) => !columns.includes(key))) {
      throw new Error(`insertRows: rows for ${table} do not share their columns`);
    }
  }
  const fixed = Object.entries(options.sqlValues ?? {});
  for (const [column, expression] of fixed) {
    assertIdentifier(column);
    if (expression !== "NOW()") throw new Error(`insertRows: unsupported SQL value for ${column}`);
  }
  const returning = options.returning ?? [];
  returning.forEach((column) => column === "*" || assertIdentifier(column));

  const chunkSize = options.chunkSize ?? INSERT_ROWS_CHUNK;
  const allColumns = [...columns, ...fixed.map(([column]) => column)];
  const stored: any[] = [];
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = rows.slice(offset, offset + chunkSize);
    const replacements: Record<string, unknown> = {};
    const values = chunk.map((row, i) => {
      const placeholders = columns.map((column) => {
        replacements[`${column}_${i}`] = row[column] === undefined ? null : row[column];
        return `:${column}_${i}`;
      });
      return `(${[...placeholders, ...fixed.map(([, expression]) => expression)].join(", ")})`;
    });
    const sql = `INSERT INTO ${table} (${allColumns.join(", ")}) VALUES ${values.join(", ")}${
      returning.length > 0 ? ` RETURNING ${returning.join(", ")}` : ""
    }`;
    const result = await sequelize.query(sql, {
      replacements,
      ...(options.transaction ? { transaction: options.transaction } : {}),
      ...(options.model ? { mapToModel: true, model: options.model } : {}),
    });
    stored.push(...((options.model ? result : result[0]) as any[]));
  }
  return stored;
}

/**
 * The ids of inserted rows in the order of `keys`, matched by `keyColumn`.
 * A key given more than once takes the returned rows for it in turn.
 */
export function idsInOrder(
  returned: Array<Record<string, any>>,
  keyColumn: string,
  keys: number[],
): number[] {
  const byKey = new Map<number, number[]>();
  for (const row of returned) {
    const key = Number(row[keyColumn]);
    const bucket = byKey.get(key);
    if (bucket) bucket.push(Number(row.id));
    else byKey.set(key, [Number(row.id)]);
  }
  return keys.map((key) => {
    const id = byKey.get(Number(key))?.shift();
    if (id === undefined) throw new Error(`insertRows: no row returned for ${keyColumn} ${key}`);
    return id;
  });
}
