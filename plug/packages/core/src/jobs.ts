// pg-boss queue names and payloads shared by web (producer) and worker (consumer).
export const JOBS = {
  catalogRefresh: "catalog.refresh",          // {} cron 02:00 America/Los_Angeles
  runSchedule: "run.schedule",                // {} every 15 min: enqueue students whose run is due
  runStudent: "run.student",                  // RunStudentPayload
  submitApplication: "application.submit",    // SubmitPayload (student tapped Send, or autopilot)
  regenerateAnswer: "answer.regenerate",      // { applicationId, answerId, instruction? }
  digestSchedule: "digest.schedule",          // {} every 15 min
  digestSend: "digest.send",                  // { userId, forDate }
  inboundEmail: "inbound.email",              // { inboundEmailId }
  retention: "maintenance.retention",         // {} daily
  deleteUser: "user.delete",                  // { userId }
  voiceUpdate: "voice.update",                // { userId } weekly learning from edits
} as const;

export type JobName = (typeof JOBS)[keyof typeof JOBS];

export interface RunStudentPayload { userId: string; reason?: "schedule" | "manual" | "onboarding" }
export interface SubmitPayload { applicationId: string; userId: string; approvedBy: "student" | "autopilot" }
