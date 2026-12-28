// The owner-agreed introductory offer is distinct from hypothetical pricing drafts.
// Calendar dates are Indian-market dates, not elapsed milliseconds from onboarding.
export const INTRODUCTORY_OFFER_DAYS = 90;

export function previewLaunchOffer(params) {
  const values = [...params];
  if (values.length === 0) return {state:'unscheduled'};
  if (values.length !== 1 || values[0][0] !== 'proposedLaunchDate') return {state:'invalid'};
  const value = values[0][1];
  if (!/^[2-9]\d{3}-\d{2}-\d{2}$/.test(value)) return {state:'invalid'};
  const date = new Date(value+'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) return {state:'invalid'};
  const addDays = days => {
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate()+days);
    const result = next.toISOString();
    return /^\d{4}-/.test(result) ? result.slice(0,10) : null;
  };
  const finalOfferDate = addDays(INTRODUCTORY_OFFER_DAYS-1);
  const reviewFromDate = addDays(INTRODUCTORY_OFFER_DAYS);
  if (!finalOfferDate || !reviewFromDate) return {state:'invalid'};
  return {state:'preview_only',proposedLaunchDate:value,finalOfferDate,reviewFromDate};
}
