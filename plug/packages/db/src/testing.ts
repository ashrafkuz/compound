import { migrate, recreateDatabase } from "./migrate";
import { closeDb, databaseUrl } from "./client";

/** Fresh test database with all migrations applied. Only runs against localhost databases named plug_*. */
export async function resetTestDb() {
  await closeDb();
  const url = databaseUrl();
  await recreateDatabase(url);
  await migrate(url, () => {});
}
