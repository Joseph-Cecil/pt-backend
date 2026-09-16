/**
 * Shared safety guards for seed and migration scripts.
 *
 * Seed scripts create accounts with known passwords and, in some cases, delete
 * data outright. Neither is ever appropriate against production, so every such
 * script routes its connection string through here first.
 */

/** Database name from a mongodb URI, ignoring any query string. */
export const databaseNameFrom = (uri: string): string => {
  const afterHost = uri.split("://")[1]?.split("/").slice(1).join("/") ?? "";
  return afterHost.split("?")[0].toLowerCase();
};

const PROTECTED_DATABASES = ["production", "prod"];

/**
 * Resolves the connection string from the environment and refuses to continue
 * if it points anywhere production-shaped. Exits the process on failure —
 * callers can assume a safe, non-empty URI on return.
 */
export const requireNonProductionUri = (scriptName: string): { uri: string; dbName: string } => {
  const uri = process.env.MONGODB_CONNECTION_STRING;

  if (!uri) {
    console.error("MONGODB_CONNECTION_STRING is not set in .env");
    process.exit(1);
  }

  if (process.env.NODE_ENV === "production") {
    console.error(`Refusing to run ${scriptName}: NODE_ENV is production.`);
    process.exit(1);
  }

  const dbName = databaseNameFrom(uri);
  if (PROTECTED_DATABASES.includes(dbName)) {
    console.error(
      `Refusing to run ${scriptName}: MONGODB_CONNECTION_STRING points at the "${dbName}" database.\n` +
        `Point it at a development database before running this script.`
    );
    process.exit(1);
  }

  return { uri, dbName: dbName || "(default)" };
};
