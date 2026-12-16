'use client';

import { useSyncExternalStore } from 'react';

const noChange = () => () => undefined;
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
// The studio's zone until the page is live in the browser (the server cannot know the viewer's).
const studioZone = () => 'America/Toronto';

// A moment shown in the reader's own time zone: whoever opens the admin reads their clock.
export function LocalTime({ at, locale }: { at: string; locale: string }) {
  const timeZone = useSyncExternalStore(noChange, browserZone, studioZone);
  const text = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(at));
  return <time dateTime={at}>{text}</time>;
}
