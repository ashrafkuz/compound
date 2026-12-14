// Five synthetic students and five synthetic programs for the humanizer eval (docs/04 §7). No real data.
import { makeProgram, makeStudent, type Preferences, type Program, type StudentContext, type StudentProfile } from "@plug/core";
import { buildVoiceProfile } from "../src/voice";

/** makeStudent with partial profile/preferences overrides typed correctly (core's signature intersects them). */
export type StudentOverrides = Omit<Partial<StudentContext>, "profile" | "preferences"> & { profile?: Partial<StudentProfile>; preferences?: Partial<Preferences> };
export const student = (over: StudentOverrides = {}): StudentContext => makeStudent(over as Parameters<typeof makeStudent>[0]);

function withVoice(ctx: StudentContext, personalRules: string[] = [], strict = false): StudentContext {
  return { ...ctx, voice: buildVoiceProfile({ samples: ctx.writingSamples, interview: ctx.interview, personalRules, strict }) };
}

export function evalStudents(): Array<{ id: string; ctx: StudentContext }> {
  const maya = withVoice(student());

  const priya = withVoice(
    student({
      profile: {
        userId: "00000000-0000-4000-8000-000000000002", firstName: "Priya", lastName: "Samplewell", email: "priya.samplewell@berkeley.edu",
        classYear: 2, gradYear: 2029, majors: ["Electrical Engineering and Computer Sciences"], minors: [], gpa: 3.91, gpaShareMode: "always",
        links: { linkedin: "https://linkedin.com/in/priya-samplewell-synthetic", github: "https://github.com/priya-synthetic" },
      },
      preferences: { industries: ["tech_swe"] },
      workAuth: { status: "visa", visaType: "F-1", needsSponsorshipNow: false, needsSponsorshipFuture: true, confirmedAt: "2026-11-02T00:00:00Z" },
      resume: {
        name: "Priya Samplewell", email: "priya.samplewell@berkeley.edu",
        education: [{ school: "University of California, Berkeley", degree: "BS", major: "Electrical Engineering and Computer Sciences", gradMonth: 5, gradYear: 2029, gpa: 3.91 }],
        experience: [
          { org: "Bayside Library (synthetic)", title: "Tech Help Desk Assistant", start: "2024-06", end: "2025-08", bullets: ["Answered about 30 laptop and printer questions a week", "Wrote a one-page printer guide that cut repeat questions in half"] },
          { org: "Professor Lin's Robotics Lab (synthetic)", title: "Undergraduate Researcher", start: "2026-01", bullets: ["Wrote Python scripts to clean sensor logs from 12 test runs", "Presented results at the lab's weekly meeting"] },
        ],
        leadership: [{ org: "Hackers at Berkeley (synthetic)", title: "Workshop Lead", start: "2025-09", bullets: ["Taught an intro Git workshop to 45 freshmen", "Wrote the starter repo used in 3 workshops"] }],
        skills: ["Python", "Java", "C"], awards: ["Cal Hacks 2025 Best Beginner Hack (synthetic)"], links: [],
      },
      interview: {
        whyIndustry: "I broke our family computer when I was twelve and fixed it with a forum post and a screwdriver. After that I kept taking things apart to see how they worked, and code was the cheapest thing to take apart.",
        ledSomething: "I ran the Git workshop for freshmen. The first time, half the room couldn't install Git, so I rewrote the setup guide and the next session started on time.",
        proudOf: "I wrote a small app that tells my roommates when the laundry machines in our building are free. Eleven people use it.",
      },
      writingSamples: [
        "My parents moved here from Pune when I was four. At home we spoke Marathi; at school I learned English mostly from library books, which is probably why I still read manuals for fun. I translated forms for my mom until high school.",
        "The robotics lab is quiet in a way I like. Most days I'm cleaning sensor logs: the robot drives, the sensors lie a little, and my scripts try to figure out by how much. It is slow work. I enjoy it anyway.",
      ],
    }),
    [],
    true,
  );

  const marcus = withVoice(
    student({
      profile: {
        userId: "00000000-0000-4000-8000-000000000003", firstName: "Marcus", lastName: "Fixture", email: "marcus.fixture@berkeley.edu",
        classYear: 2, gradYear: 2029, majors: ["Political Economy"], minors: ["Public Policy"], gpa: 3.62, gpaShareMode: "if_asked", relocate: false,
      },
      preferences: { industries: ["consulting"] },
      resume: {
        name: "Marcus Fixture", email: "marcus.fixture@berkeley.edu",
        education: [{ school: "University of California, Berkeley", degree: "BA", major: "Political Economy", gradMonth: 5, gradYear: 2029, gpa: 3.62 }],
        experience: [{ org: "City of Oakland Youth Council (synthetic)", title: "Policy Intern", start: "2025-06", end: "2025-08", bullets: ["Surveyed 120 residents about bus routes", "Drafted a two-page memo the council used in a June hearing"] }],
        leadership: [
          { org: "Berkeley Consulting Group (synthetic)", title: "Project Associate", start: "2025-09", bullets: ["Sized the market for a campus food startup with a team of 4", "Presented a pricing recommendation to the founders"] },
          { org: "Debate Society (synthetic)", title: "Novice Coach", start: "2026-01", bullets: ["Coached 8 new debaters through their first tournament"] },
        ],
        skills: ["Excel", "PowerPoint", "Stata"], awards: ["Model UN Outstanding Delegate (2024)"], links: [],
      },
      interview: {
        whyIndustry: "In the youth council I watched a good idea die because nobody could explain the numbers behind it. I want to be the person who can.",
        ledSomething: "I coached eight new debaters for their first tournament. Two of them broke to elimination rounds, which nobody expected, including them.",
        proudOf: "The bus route memo. It was two pages, and the council quoted one of my charts in the hearing.",
      },
      writingSamples: [
        "The council meeting ran three hours. Most of it was public comment, and most public comment was about parking. I took notes on every speaker because I had been told to, and by the end I had a spreadsheet of complaints sorted by street. Nobody asked for it. The chair used it the next month.",
        "Debate taught me that the best argument is usually the shorter one. I still lose rounds by saying too much.",
      ],
    }),
  );

  const elena = withVoice(
    student({
      profile: {
        userId: "00000000-0000-4000-8000-000000000004", firstName: "Elena", lastName: "Mockford", email: "elena.mockford@berkeley.edu",
        classYear: 1, gradYear: 2030, majors: ["Business Administration"], minors: [], gpa: 3.7, gpaShareMode: "never",
      },
      preferences: { industries: ["finance_am"] },
      workAuth: { status: "permanent_resident", visaType: null, needsSponsorshipNow: false, needsSponsorshipFuture: false, confirmedAt: "2026-11-20T00:00:00Z" },
      eligibility: { firstGen: true, gender: "Woman", raceEthnicity: null, veteran: false, disability: null, lgbtq: null, lowIncome: null, eeoAnswerMode: { gender: "answer", veteran: "answer" }, useForMatching: true },
      resume: {
        name: "Elena Mockford", email: "elena.mockford@berkeley.edu",
        education: [{ school: "University of California, Berkeley", degree: "BS", major: "Business Administration", gradMonth: 5, gradYear: 2030, gpa: 3.7 }],
        experience: [{ org: "Rosa's Bakery (synthetic)", title: "Counter Staff", start: "2023-09", end: "2026-06", bullets: ["Opened the shop on Saturdays for two years", "Tracked flour and sugar orders in a shared spreadsheet"] }],
        leadership: [{ org: "Women in Finance at Berkeley (synthetic)", title: "First-Year Representative", start: "2026-09", bullets: ["Organised a resume night for 25 first-years", "Wrote the club's weekly markets email"] }],
        skills: ["Excel", "Spanish"], awards: ["School Maths Prize (2025)"], links: [],
      },
      interview: {
        whyIndustry: "My mum kept our family savings in a tin until I was fifteen. When I showed her an index fund she didn't trust it, so I spent a summer learning enough to explain it properly.",
        ledSomething: "I organised the first-year resume night for the women in finance club. We had 25 people and ran out of pizza by seven, which I now plan for.",
        proudOf: "Convincing my mum to open a brokerage account. She checks it more than I do.",
      },
      writingSamples: [
        "I grew up in a flat above the bakery where I later worked. My family came from Valencia, and money was something you saved, never something you talked about. I was the first in my family to go to university, so most of what I know about finance I learnt from library books and a lot of questions.",
        "Saturdays at the bakery started at five. I liked the quiet before the first customer; the ovens, the radio, the smell of the first batch. I learnt more about margins from flour prices than from any class.",
      ],
    }),
    ["never say passionate", "no em dashes"],
  );

  const sam = withVoice(
    student({
      profile: {
        userId: "00000000-0000-4000-8000-000000000005", firstName: "Sam", lastName: "Demoson", email: "sam.demoson@berkeley.edu",
        classYear: 3, gradYear: 2028, majors: ["Statistics"], minors: ["Computer Science"], gpa: null, gpaShareMode: "if_asked",
      },
      preferences: { industries: ["tech_data"] },
      workAuth: null,
      eligibility: null,
      resume: {
        name: "Sam Demoson", email: "sam.demoson@berkeley.edu",
        education: [{ school: "University of California, Berkeley", degree: "BA", major: "Statistics", gradMonth: 5, gradYear: 2028 }],
        experience: [
          { org: "Campus Recreation (synthetic)", title: "Data Assistant", start: "2025-01", end: "2026-05", bullets: ["Built a weekly gym attendance dashboard in Tableau", "Found that Tuesday classes were half empty, so the schedule moved two of them"] },
        ],
        leadership: [{ org: "Statistics Undergraduate Association (synthetic)", title: "Events Chair", start: "2026-08", bullets: ["Ran 6 R workshops with about 20 students each"] }],
        skills: ["R", "Python", "SQL", "Tableau"], awards: [], links: [],
      },
      interview: {
        whyIndustry: "I like when a chart settles an argument. At the gym job people argued about which classes were popular, and the dashboard ended it in a week.",
        ledSomething: "I ran the R workshops for the stats club. The first one went badly because I talked for forty minutes, so I cut the talking to ten and let people code.",
        proudOf: "The gym dashboard. Two classes moved because of it.",
      },
      writingSamples: ["I'm the person who reads the methods section first. If a study doesn't say how it picked its sample, I stop trusting it. That habit started in a high school stats class and hasn't left."],
    }),
    ["never say leverage"],
  );

  return [
    { id: "maya", ctx: maya },
    { id: "priya", ctx: priya },
    { id: "marcus", ctx: marcus },
    { id: "elena", ctx: elena },
    { id: "sam", ctx: sam },
  ];
}

export function evalPrograms(): Array<{ program: Program; firmPage: { url: string; text: string } | null }> {
  const mk = (over: Partial<Program>, firmPage: { url: string; text: string } | null = null) => ({ program: makeProgram(over), firmPage });
  return [
    mk({}),
    mk({
      id: "prog-2", firmId: "firm-2", firmName: "Harborview Partners", title: "Sophomore Consulting Fellowship", programType: "fellowship", track: "consulting",
      applyUrl: "http://localhost:4100/lever/harborview/2002", atsType: "lever", requisitionId: "2002",
      description: "Fellows spend ten weeks on two client cases with a small team. Each fellow is paired with a second-year consultant as a mentor. The fellowship ends with a presentation to a client team in our Chicago office.",
    }),
    mk(
      {
        id: "prog-3", firmId: "firm-3", firmName: "Northwind Labs", title: "Explore Software Engineering Internship", programType: "summer_internship", track: "tech_swe",
        applyUrl: "http://localhost:4100/ashby/northwind/3003", atsType: "ashby", requisitionId: "3003",
        description: "Explore interns join a product team for twelve weeks and ship code to production. Every intern has a dedicated mentor and a weekly code review.",
      },
      { url: "http://localhost:4100/ashby/northwind/students", text: "Our student programs are built for first and second year students. Interns pair with an engineer on their first project and present a demo in week twelve." },
    ),
    mk({
      id: "prog-4", firmId: "firm-4", firmName: "Bluegate Asset Management", title: "Early Insight Week", programType: "early_insight", track: "finance_am",
      applyUrl: "http://localhost:4100/greenhouse/bluegate/jobs/4004", requisitionId: "4004",
      description: "Early Insight Week is a five-day program for first-year students. Students sit with portfolio managers and research analysts and pitch a stock to a panel on the last day.",
    }),
    mk({
      id: "prog-5", firmId: "firm-5", firmName: "Meridian Data Co", title: "Data Science Summer Internship", programType: "summer_internship", track: "tech_data",
      applyUrl: "http://localhost:4100/greenhouse/meridian/jobs/5005", requisitionId: "5005",
      description: "Interns work on one forecasting project with real customer data for eleven weeks. The internship includes weekly talks from our analytics leads.",
    }),
  ];
}
