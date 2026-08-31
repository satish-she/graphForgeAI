import { Pool } from 'pg';
import { config } from '../config';

export const pgPool = new Pool({ connectionString: config.databaseUrl });

export async function query<T = Record<string, unknown>>(
  sql: string,
  values: unknown[] = []
): Promise<T[]> {
  const result = await pgPool.query(sql, values);
  return result.rows as T[];
}
