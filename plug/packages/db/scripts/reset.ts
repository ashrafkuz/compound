import { migrate, recreateDatabase } from "../src/migrate";
import { seed } from "../src/seed";
import { closeDb } from "../src/client";
const url = process.env.DATABASE_URL!;
await recreateDatabase(url);
await migrate(url);
await seed(undefined, { log: console.log });
await closeDb();
