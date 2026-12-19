import { CalendarPlus, Download } from 'lucide-react';
import { Button, ButtonAnchor, useToast } from '@/components/ui';
import { SITE_URL } from '@/lib/utils';
import { buildIcs, googleCalendarUrl, icsFileName, type CalendarEvent } from '../lib/ics';

export function siteOrigin() {
  return SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '');
}

/** "Add to calendar": a downloadable .ics file (Apple, Outlook, most apps) and a Google Calendar link. */
export function AddToCalendar({ event }: { event: CalendarEvent }) {
  const toast = useToast();
  const origin = siteOrigin();

  function download() {
    try {
      const blob = new Blob([buildIcs(event, { origin })], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = icsFileName(event.slug);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error('The calendar file could not be created. Try the Google Calendar link instead.');
    }
  }

  return (
    <div className="flex flex-wrap gap-3">
      {/* Long labels may wrap (200% text size, narrow phones) instead of overflowing: ux-a11y-perf-11. */}
      <Button variant="outline" onClick={download} className="whitespace-normal text-left">
        <Download className="h-4 w-4" aria-hidden="true" />
        Download calendar file
      </Button>
      <ButtonAnchor variant="outline" href={googleCalendarUrl(event, { origin })} external className="whitespace-normal text-left">
        <CalendarPlus className="h-4 w-4" aria-hidden="true" />
        Add to Google Calendar
        <span className="sr-only">(opens in a new tab)</span>
      </ButtonAnchor>
    </div>
  );
}
