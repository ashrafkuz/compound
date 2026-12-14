export { FakeLlm, hardFilter } from "@plug/core";
import { getDb, loadStudentContext } from "@plug/db";
export const loadStudentContextSafe = (id: string) => loadStudentContext(getDb(), id);
