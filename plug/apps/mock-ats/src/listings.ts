// Listing APIs shaped like the real public job-board APIs:
//   Greenhouse  GET https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true
//   Lever       GET https://api.lever.co/v0/postings/{company}?mode=json
//   Ashby       GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true
import { esc } from "./render";
import { stableNumber, stableUuid, type MockJob } from "./catalog";

export function applyPath(job: MockJob): string {
  if (job.ats === "greenhouse") return `/greenhouse/${job.firm.slug}/jobs/${job.id}`;
  if (job.ats === "lever") return `/lever/${job.firm.slug}/${job.id}`;
  return `/ashby/${job.firm.slug}/${job.id}`;
}

export function greenhouseJob(job: MockJob, base: string, content: boolean) {
  const officeId = stableNumber(`gh-office:${job.location}`, 7);
  const deptId = stableNumber(`gh-dept:${job.firm.slug}:${job.department}`, 7);
  const out: Record<string, unknown> = {
    absolute_url: `${base}${applyPath(job)}`,
    data_compliance: [{ type: "gdpr", requires_consent: false, requires_processing_consent: false, requires_retention_consent: false, retention_period: null, demographic_data_consent_applies: false }],
    internal_job_id: stableNumber(`gh-internal:${job.firm.slug}:${job.id}`, 7),
    location: { name: job.location },
    metadata: null,
    id: Number(job.id),
    updated_at: job.updatedAt.replace(/\.\d{3}Z$/, "-00:00"),
    requisition_id: `REQ-${job.id}`,
    title: job.title,
    company_name: job.firm.name,
    first_published: job.postedAt.replace(/\.\d{3}Z$/, "-00:00"),
  };
  if (content) {
    out.content = esc(job.descriptionHtml);
    out.departments = [{ id: deptId, name: job.department, child_ids: [], parent_id: null }];
    out.offices = [{ id: officeId, name: job.location, location: job.location, child_ids: [], parent_id: null }];
  }
  return out;
}

export function greenhouseBoard(jobs: MockJob[], base: string, content: boolean) {
  return { jobs: jobs.map((j) => greenhouseJob(j, base, content)), meta: { total: jobs.length } };
}

export function leverPostings(jobs: MockJob[], base: string) {
  return jobs.map((j) => {
    const paras = j.descriptionPlain.split("\n\n");
    return {
      // Real Lever ids are UUIDs; the mock uses the seed's numeric id so apply URLs match the seed.
      id: j.id,
      text: j.title,
      categories: { commitment: "Internship", department: j.department, location: j.location, team: j.track.replace(/_/g, " "), allLocations: [j.location] },
      country: "US",
      workplaceType: j.location === "Remote" ? "remote" : "onsite",
      opening: "", openingPlain: "",
      description: j.descriptionHtml,
      descriptionPlain: j.descriptionPlain,
      descriptionBody: j.descriptionHtml, descriptionBodyPlain: j.descriptionPlain,
      lists: [{ text: "Who should apply", content: "<li>Currently enrolled in a bachelor's degree program</li><li>Strong interest in the industry</li>" }],
      additional: `<p>${paras[1] ?? ""}</p>`, additionalPlain: paras[1] ?? "",
      hostedUrl: `${base}${applyPath(j)}`,
      applyUrl: `${base}${applyPath(j)}/apply`,
      createdAt: Date.parse(j.postedAt),
    };
  });
}

export function ashbyBoard(jobs: MockJob[], base: string, includeCompensation: boolean) {
  return {
    apiVersion: "1",
    jobs: jobs.map((j) => {
      const [locality, region] = j.location === "Remote" ? [null, null] : j.location.split(", ");
      const job: Record<string, unknown> = {
        id: stableUuid(`ashby-job:${j.firm.slug}:${j.id}`),
        title: j.title,
        department: j.department,
        team: j.track.replace(/_/g, " "),
        employmentType: "Intern",
        location: j.location,
        secondaryLocations: [],
        publishedAt: j.postedAt,
        isListed: true,
        isRemote: j.location === "Remote",
        workplaceType: j.location === "Remote" ? "Remote" : "OnSite",
        address: { postalAddress: { addressLocality: locality, addressRegion: region, addressCountry: "United States" } },
        jobUrl: `${base}${applyPath(j)}`,
        applyUrl: `${base}${applyPath(j)}/application`,
        descriptionHtml: j.descriptionHtml,
        descriptionPlain: j.descriptionPlain,
        // Mock-only convenience: the seed requisition id (Ashby's real ids are UUIDs, as in `id`).
        requisitionId: j.id,
      };
      if (includeCompensation) job.compensation = { compensationTierSummary: null, scrapeableCompensationSalarySummary: null, compensationTiers: [], summaryComponents: [] };
      return job;
    }),
  };
}
