export const LIMITS = {
  perStudent: {
    submissionsPerRun: 15,
    submissionsPerFirmPerRun: 1,
    submissionsPerWeek: 40,
    defaultMaxRolesPerFirmPerCycle: 3,
  },
  perAtsDomain: {
    maxConcurrentSessions: 3,
    minSecondsBetweenSubmissionsSameBoard: 20,
  },
  llmCostPerRunCents: { alert: 50, hardStop: 150 },
  browserMinutesPerMonthAlert: 120,
  crawler: { minMsBetweenRequestsPerDomain: 1000, maxRetries: 3 },
  fitHiddenBelow: 40,
  qaConfidenceThreshold: 0.85,
  formReaderConfidenceThreshold: 0.9,
  answerBankSimilarity: 0.9,
  autopilotLiteMaxFreeTextChars: 300,
  sameness: { maxNgramOverlap: 0.4, lookback: 10 },
  resumeMaxBytes: 5 * 1024 * 1024,
} as const;
