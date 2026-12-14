// Tests never talk to real third parties. Force the offline LLM and dry-run integrations.
process.env.PLUG_LLM_PROVIDER = process.env.PLUG_LLM_PROVIDER ?? "fake";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgres://postgres@localhost:54322/plug_test";
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY ?? "dGVzdC1rZXktZm9yLXBsdWctb25seS0zMi1ieXRlcyE=";
process.env.AUTO_SUBMIT_GLOBAL_ENABLED = process.env.AUTO_SUBMIT_GLOBAL_ENABLED ?? "true";
