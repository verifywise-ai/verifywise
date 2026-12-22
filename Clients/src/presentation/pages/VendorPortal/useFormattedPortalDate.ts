import { useCallback } from "react";
import { getLanguage } from "../../../i18n/domTranslator";

/**
 * A date as the portal shows it. A vendor contact has no saved date format, so the date is
 * written out in the language of the portal; a calendar date (`YYYY-MM-DD`) stays that day in
 * every time zone.
 */
export default function useFormattedPortalDate() {
  return useCallback((value: string | null | undefined): string => {
    if (!value) return "—";
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = new Date(dateOnly ? `${value}T00:00:00Z` : value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(getLanguage(), {
      dateStyle: "long",
      ...(dateOnly ? { timeZone: "UTC" } : {}),
    }).format(date);
  }, []);
}
