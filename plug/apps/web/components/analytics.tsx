"use client";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { isKnownEvent, sanitizeProps, type AnalyticsEvent } from "@/lib/analytics-sanitize";

type Track = (event: AnalyticsEvent, props?: Record<string, unknown>) => void;
type PH = { capture: (e: string, p?: object) => void; identify: (id: string) => void; reset: () => void };

const Ctx = createContext<{ track: Track; identify: (id: string) => void; reset: () => void }>({ track: () => {}, identify: () => {}, reset: () => {} });

let ph: PH | null = null;
let loading: Promise<PH | null> | null = null;

function load(key: string, host: string): Promise<PH | null> {
  if (!key) return Promise.resolve(null);
  if (ph) return Promise.resolve(ph);
  loading =
    loading ??
    import("posthog-js").then((m) => {
      const posthog = m.default;
      posthog.init(key, {
        api_host: host,
        autocapture: false,
        capture_pageview: true,
        disable_session_recording: true,
        person_profiles: "identified_only",
        // Never send form inputs or page text.
        mask_all_text: true,
        mask_all_element_attributes: true,
      });
      ph = posthog as unknown as PH;
      return ph;
    });
  return loading;
}

/** PostHog only runs when NEXT_PUBLIC_POSTHOG_KEY is set. Every payload goes through sanitizeProps. */
export function AnalyticsProvider({ posthogKey, posthogHost, children }: { posthogKey: string; posthogHost: string; children: ReactNode }) {
  const value = {
    track: ((event, props) => {
      if (!isKnownEvent(event)) return;
      void load(posthogKey, posthogHost).then((p) => p?.capture(event, sanitizeProps(props)));
    }) as Track,
    identify: (id: string) => void load(posthogKey, posthogHost).then((p) => p?.identify(id)),
    reset: () => void load(posthogKey, posthogHost).then((p) => p?.reset()),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAnalytics() {
  return useContext(Ctx);
}

/** Fire one event when mounted (server components drop this in after an action). */
export function TrackOnMount({ event, props, identify }: { event?: AnalyticsEvent; props?: Record<string, unknown>; identify?: string }) {
  const { track, identify: id } = useAnalytics();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    if (identify) id(identify);
    if (event) track(event, props);
  }, [event, identify, id, props, track]);
  return null;
}
