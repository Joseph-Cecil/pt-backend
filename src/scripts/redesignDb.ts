/**
 * Resolve a Mongo URI that points at a dedicated redesign sandbox database.
 *
 * Isolation model:
 *   - Original cluster stays untouched.
 *   - We only change the *database name* in the path (not credentials/host).
 *   - Default sandbox name: agodeliver_ui_redesign
 *
 * Override with REDESIGN_DB_NAME in the environment.
 */
export const REDESIGN_DB_DEFAULT = "agodeliver_ui_redesign";

export const databaseNameFrom = (uri: string): string => {
  const afterHost = uri.split("://")[1]?.split("/").slice(1).join("/") ?? "";
  return afterHost.split("?")[0] || "";
};

/** Swap the database segment of a Mongo connection string. */
export const withDatabaseName = (uri: string, dbName: string): string => {
  const queryIndex = uri.indexOf("?");
  const query = queryIndex >= 0 ? uri.slice(queryIndex) : "";
  const withoutQuery = queryIndex >= 0 ? uri.slice(0, queryIndex) : uri;
  const schemeSplit = withoutQuery.indexOf("://");
  if (schemeSplit < 0) {
    throw new Error("Invalid MongoDB URI: missing scheme");
  }
  const afterScheme = withoutQuery.slice(schemeSplit + 3);
  const slashIndex = afterScheme.indexOf("/");
  if (slashIndex < 0) {
    return `${withoutQuery}/${dbName}${query}`;
  }
  const host = afterScheme.slice(0, slashIndex);
  return `${withoutQuery.slice(0, schemeSplit + 3)}${host}/${dbName}${query}`;
};

export const resolveRedesignUri = (
  baseUri: string,
  dbName = process.env.REDESIGN_DB_NAME || REDESIGN_DB_DEFAULT
): { uri: string; originalDb: string; redesignDb: string } => {
  const originalDb = databaseNameFrom(baseUri) || "(default)";
  if (["production", "prod"].includes(dbName.toLowerCase())) {
    throw new Error(`Refusing redesign sandbox name "${dbName}".`);
  }
  if (originalDb.toLowerCase() === dbName.toLowerCase()) {
    throw new Error(
      `Redesign DB name "${dbName}" matches the current database. ` +
        `Choose a different REDESIGN_DB_NAME so the original DB stays intact.`
    );
  }
  return {
    uri: withDatabaseName(baseUri, dbName),
    originalDb,
    redesignDb: dbName,
  };
};
