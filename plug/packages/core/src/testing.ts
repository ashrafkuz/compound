// Synthetic fixtures for tests. Never real student data.
import type { Program, StudentContext } from "./types";

export type StudentOverrides = Omit<Partial<StudentContext>, "profile" | "preferences"> & { profile?: Partial<StudentContext["profile"]>; preferences?: Partial<StudentContext["preferences"]> };

export function makeStudent(over: StudentOverrides = {}): StudentContext {
  const base: StudentContext = {
    profile: {
      userId: "00000000-0000-4000-8000-000000000001",
      firstName: "Maya", lastName: "Testwell", preferredName: null, email: "maya.testwell@berkeley.edu", phone: "510-555-0100",
      school: "UC Berkeley", classYear: 1, gradMonth: 5, gradYear: 2030, majors: ["Economics"], minors: ["Data Science"],
      gpa: 3.8, gpaShareMode: "if_asked", locationCity: "Berkeley, CA", relocate: true, preferredCities: ["San Francisco", "New York"],
      links: { linkedin: "https://linkedin.com/in/maya-testwell-synthetic" }, timezone: "America/Los_Angeles",
    },
    preferences: {
      industries: ["finance_ib", "consulting"], programTypes: ["early_insight", "diversity", "sophomore_internship"],
      priorityFirms: [], excludedFirms: [], autopilotLevel: 1, runFrequency: "daily", maxSubmissionsPerRun: 15,
      digestChannel: "email", digestTime: "07:30", quietUntil: null, showLowFit: false, alwaysReviewEssays: false,
    },
    workAuth: { status: "us_citizen", visaType: null, needsSponsorshipNow: false, needsSponsorshipFuture: false, confirmedAt: "2026-12-01T00:00:00Z" },
    eligibility: { firstGen: true, gender: null, raceEthnicity: null, veteran: null, disability: null, lgbtq: null, lowIncome: null, eeoAnswerMode: {}, useForMatching: true },
    resume: {
      name: "Maya Testwell", email: "maya.testwell@berkeley.edu",
      education: [{ school: "University of California, Berkeley", degree: "BA", major: "Economics", gradMonth: 5, gradYear: 2030, gpa: 3.8 }],
      experience: [{ org: "Golden Bear Coffee", title: "Shift Lead", start: "2025-06", end: "2026-08", bullets: ["Ran weekend shifts for a team of 6", "Cut opening prep time from 50 to 35 minutes by reorganizing the stock room"] }],
      leadership: [{ org: "Berkeley Investment Club (synthetic)", title: "Analyst", start: "2026-09", bullets: ["Pitched a consumer staples stock to 40 members", "Built a DCF model in Excel"] }],
      skills: ["Excel", "Python", "Spanish"], awards: ["DECA State Finalist, Personal Finance Literacy (2025)"], links: [],
    },
    resumeFile: { path: "synthetic/maya-resume.pdf", filename: "Maya_Testwell_Resume.pdf" },
    interview: {
      whyIndustry: "My uncle ran a small restaurant and I did his books in high school. I got curious about how bigger companies raise money, so I joined the investment club the first week.",
      ledSomething: "At the coffee shop I ran weekend shifts. We kept running out of cups during the rush, so I redid how we stocked the back room and opening prep went from 50 minutes to 35.",
      proudOf: "I taught myself enough Python over one summer to scrape box scores for my fantasy league.",
    },
    writingSamples: [
      "I didn't grow up around finance. My uncle's restaurant was the closest thing, and most of what I learned came from sitting at his counter with a calculator (and a lot of receipts). He'd ask me why the numbers looked off; usually it was napkins. I still think about that.",
    ],
    voice: null,
  };
  return {
    ...base,
    ...over,
    profile: { ...base.profile, ...(over.profile ?? {}) },
    preferences: { ...base.preferences, ...(over.preferences ?? {}) },
  } as StudentContext;
}

export function makeProgram(over: Partial<Program> = {}): Program {
  return {
    id: "prog-1", firmId: "firm-1", firmName: "Example Capital", title: "Sophomore Insight Program", programType: "early_insight",
    track: "finance_ib", locations: ["New York, NY"], classYears: [1, 2], gradWindow: null, eligibilityGroups: [], workAuthRule: "any",
    opensAt: "2026-12-01T00:00:00Z", closesAt: "2027-02-01T00:00:00Z", rolling: false, applyUrl: "http://localhost:4100/greenhouse/example-capital/jobs/1001",
    atsType: "greenhouse", requisitionId: "1001", comp: null, description: "A two-day program for first and second year students.", foundFirst: false,
    status: "live", confidence: 1, ...over,
  };
}
