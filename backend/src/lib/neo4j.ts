import neo4j, { Integer, Node, Relationship, isInt, isNode, isRelationship } from 'neo4j-driver';
import { config } from '../config';

export const neo4jInt = (n: number): Integer => neo4j.int(n);

/** Recursively converts Neo4j driver types (Integer, Node, Relationship) to plain JS values. */
function deserialize(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (isInt(value as Integer)) return (value as Integer).toNumber();
  if (isNode(value as Node)) {
    const node = value as Node;
    return { id: deserialize(node.identity), labels: node.labels, ...deserializeObject(node.properties) };
  }
  if (isRelationship(value as Relationship)) {
    const rel = value as Relationship;
    return { id: deserialize(rel.identity), type: rel.type, ...deserializeObject(rel.properties) };
  }
  if (Array.isArray(value)) return value.map(deserialize);
  if (typeof value === 'object') return deserializeObject(value as Record<string, unknown>);
  return value;
}

function deserializeObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = deserialize(v);
  return out;
}

export const neo4jDriver = neo4j.driver(
  config.neo4j.uri,
  neo4j.auth.basic(config.neo4j.username, config.neo4j.password),
  { maxConnectionPoolSize: 50 }
);

export function getSession() {
  return neo4jDriver.session();
}

export async function runQuery<T = Record<string, unknown>>(
  cypher: string,
  params: Record<string, unknown> = {}
): Promise<T[]> {
  const session = getSession();
  try {
    const result = await session.run(cypher, params);
    return result.records.map((r) => deserialize(r.toObject()) as T);
  } finally {
    await session.close();
  }
}
