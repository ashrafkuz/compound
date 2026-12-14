export type PlanCode = "free" | "season" | "year" | "sponsored";

export interface PlanFeatures {
  runFrequency: Array<"daily" | "every_other_day" | "twice_weekly" | "weekly">;
  draftsPerSeason: number | null; // null = unlimited
  autopilotLevels: number[];
  digest: "daily" | "weekly";
  sms: boolean;
  calendarFeed: boolean;
  exports: boolean;
}

export interface Plan {
  code: PlanCode;
  name: string;
  priceCents: number;
  seasonMonths: number;
  features: PlanFeatures;
}

const paid: PlanFeatures = {
  runFrequency: ["daily", "every_other_day", "twice_weekly"],
  draftsPerSeason: null,
  autopilotLevels: [0, 1, 2, 3],
  digest: "daily",
  sms: true,
  calendarFeed: true,
  exports: true,
};

export const PLANS: Record<PlanCode, Plan> = {
  free: {
    code: "free",
    name: "Free",
    priceCents: 0,
    seasonMonths: 4,
    features: {
      runFrequency: ["weekly"],
      draftsPerSeason: 5,
      autopilotLevels: [0, 1],
      digest: "weekly",
      sms: false,
      calendarFeed: false,
      exports: false,
    },
  },
  season: { code: "season", name: "Season Pass", priceCents: 1900, seasonMonths: 4, features: paid },
  year: { code: "year", name: "Year Pass", priceCents: 3400, seasonMonths: 12, features: paid },
  sponsored: { code: "sponsored", name: "Sponsored seat", priceCents: 0, seasonMonths: 4, features: paid },
};

export const PROMOS = {
  foundingCohort: {
    enabled: process.env.PROMO_FOUNDING_ENABLED !== "false",
    maxUsers: 200,
    signupBefore: "2027-02-15T08:00:00Z",
    plan: "season" as PlanCode,
    seasonEnds: "2027-06-15T07:00:00Z",
  },
  referral: { extraDays: 7, maxPerSeason: 10 },
  sponsorSeatPriceCents: { min25: 1000, min100: 800 },
};

export function planFor(code: string | null | undefined): Plan {
  return PLANS[(code as PlanCode) ?? "free"] ?? PLANS.free;
}
