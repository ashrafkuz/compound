export interface DigestItem {
  firm: string;
  title: string;
  /** Official program page (always linked so students can verify). */
  officialUrl?: string | null;
  /** The card in Plug (queue, tracker or feed). */
  cardUrl?: string | null;
  /** One line under the title: fit reason, deadline, status, needs-you reason. */
  detail?: string | null;
  foundFirst?: boolean;
}

export interface DigestData {
  firstName: string;
  /** YYYY-MM-DD in the student's time zone. */
  forDate: string;
  frequency?: "daily" | "weekly";
  needsReview: { count: number; top: DigestItem[] };
  needsYou: DigestItem[];
  submitted: DigestItem[];
  newMatches: DigestItem[];
  opensSoon: DigestItem[];
  closingSoon: DigestItem[];
  statusChanges: DigestItem[];
}

export interface RenderedEmail { subject: string; html: string; text: string }

export interface AlertData {
  kind: "program_opened" | "interview" | "status";
  firstName: string;
  firm: string;
  title: string;
  detail: string;
  url: string;
}

export interface ReceiptData {
  firstName: string;
  planName: string;
  amountCents: number;
  currency?: string;
  paidAt: string;
  passEndsAt: string;
  paymentId: string;
}
