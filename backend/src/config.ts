import { z } from 'zod';
import 'dotenv/config';

const envSchema = z.object({
  PORT: z.string().default('3000'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CORS_ORIGINS: z.string().default('http://localhost:8080'),

  NEO4J_URI: z.string().default('bolt://localhost:7687'),
  NEO4J_USERNAME: z.string().default('neo4j'),
  NEO4J_PASSWORD: z.string().default('graphforge2026'),

  DATABASE_URL: z.string().default('postgresql://graphforge:graphforge2026@localhost:5432/graphforge'),

  // Auth mode — switch without rebuild
  // local_jwt: demo/dev (no Entra ID required)
  // entra_id: enterprise/production
  AUTH_MODE: z.enum(['local_jwt', 'entra_id']).default('local_jwt'),
  JWT_SECRET: z.string().default('graphforge-techcon2026-demo-secret-key-do-not-use-in-prod'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  ENTRA_CLIENT_ID: z.string().optional(),
  ENTRA_TENANT_ID: z.string().optional(),
  ENTRA_CLIENT_SECRET: z.string().optional(),

  // AI Provider — switch without rebuild
  AI_PROVIDER: z.enum(['ollama', 'azure_openai', 'openai']).default('ollama'),
  OLLAMA_BASE_URL: z.string().default('http://localhost:11434'),
  OLLAMA_MODEL: z.string().default('llama3.2:8b'),
  OLLAMA_EMBEDDING_MODEL: z.string().default('nomic-embed-text'),
  AZURE_OPENAI_ENDPOINT: z.string().optional(),
  AZURE_OPENAI_API_KEY: z.string().optional(),
  AZURE_OPENAI_DEPLOYMENT: z.string().optional(),
  AZURE_OPENAI_EMBEDDING_DEPLOYMENT: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().optional(),
  OPENAI_EMBEDDING_MODEL: z.string().optional(),

  // Source paths — bootstrap defaults; managed at runtime via Admin UI / connectors table
  LOCAL_DOCS_PATH: z.string().default(''),
  LOCAL_SYNC_INTERVAL_MINUTES: z.string().default('60'),
  GITHUB_TOKEN: z.string().optional(),
  GITHUB_ORG: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),

  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

const env = envSchema.parse(process.env);

export const config = {
  port: parseInt(env.PORT, 10),
  nodeEnv: env.NODE_ENV,
  corsOrigins: env.CORS_ORIGINS.split(','),

  neo4j: {
    uri: env.NEO4J_URI,
    username: env.NEO4J_USERNAME,
    password: env.NEO4J_PASSWORD,
  },

  databaseUrl: env.DATABASE_URL,

  auth: {
    // Controls which auth strategy is active. Change AUTH_MODE in .env to switch.
    mode: env.AUTH_MODE,
    jwt: {
      secret: env.JWT_SECRET,
      expiresIn: env.JWT_EXPIRES_IN,
    },
    entra: {
      clientId: env.ENTRA_CLIENT_ID,
      tenantId: env.ENTRA_TENANT_ID,
      clientSecret: env.ENTRA_CLIENT_SECRET,
    },
  },

  ai: {
    // Switch provider by changing AI_PROVIDER in .env — no code change needed.
    provider: env.AI_PROVIDER,
    ollama: {
      baseUrl: env.OLLAMA_BASE_URL,
      model: env.OLLAMA_MODEL,
      embeddingModel: env.OLLAMA_EMBEDDING_MODEL,
    },
    azureOpenai: {
      endpoint: env.AZURE_OPENAI_ENDPOINT,
      apiKey: env.AZURE_OPENAI_API_KEY,
      deployment: env.AZURE_OPENAI_DEPLOYMENT,
      embeddingDeployment: env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT,
    },
    openai: {
      apiKey: env.OPENAI_API_KEY,
      model: env.OPENAI_MODEL,
      embeddingModel: env.OPENAI_EMBEDDING_MODEL,
    },
  },

  connectors: {
    // Bootstrap values — seeded into connectors table on first run.
    // After first run, manage all source paths via Admin UI; restart not required.
    localDocsPath: env.LOCAL_DOCS_PATH,
    localSyncIntervalMinutes: parseInt(env.LOCAL_SYNC_INTERVAL_MINUTES, 10),
    github: {
      token: env.GITHUB_TOKEN,
      org: env.GITHUB_ORG,
      webhookSecret: env.GITHUB_WEBHOOK_SECRET,
    },
  },

  logLevel: env.LOG_LEVEL,
};
