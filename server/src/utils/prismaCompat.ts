export function withMongoId<T extends { id: string }>(row: T): T & { _id: string } {
  return { ...row, _id: row.id };
}

export function withMongoIds<T extends { id: string }>(rows: T[]): Array<T & { _id: string }> {
  return rows.map((row) => ({ ...row, _id: row.id }));
}

export function asJsonArray<T = Record<string, unknown>>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

export function asJsonObject<T = Record<string, unknown>>(val: unknown): T {
  return (val && typeof val === 'object' && !Array.isArray(val) ? val : {}) as T;
}
