/** One review request per finished job, so a customer is never asked twice (manual or automatic). */
export const REVIEWS_SQL = `
CREATE TABLE IF NOT EXISTS review_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id  integer NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  estimate_id  uuid NOT NULL UNIQUE REFERENCES estimates(id) ON DELETE CASCADE,
  email        text NOT NULL,
  source       text NOT NULL CHECK (source IN ('manual','auto')),
  sent_at      timestamptz NOT NULL DEFAULT now()
);
`;
