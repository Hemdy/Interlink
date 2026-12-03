import "server-only";

export {
  createRealtimePgClient,
  getDb,
  isDatabaseConfigured,
  resolveDatabaseUrl,
  type Database,
} from "./connection";
