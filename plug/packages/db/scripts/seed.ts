import { seed } from "../src/seed";
import { closeDb } from "../src/client";
await seed(undefined, { log: console.log });
await closeDb();
