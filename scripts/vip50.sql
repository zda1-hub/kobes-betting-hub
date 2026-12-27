-- Read-only progress from the webhook-backed paid roster. Never count trials.
-- Use the exact seven-day baseline, leaving change NULL if a snapshot is missing.
WITH latest AS (
  SELECT day, spot, observed_at FROM wall_spot_daily ORDER BY day DESC LIMIT 1
), progress AS (
  SELECT l.*, l.spot - p.spot AS net_seven_days, max(0,50-l.spot) AS gap,
    max(0,cast(julianday('2027-01-31')-julianday(l.day) AS INTEGER)) AS full_days_left
  FROM latest l LEFT JOIN wall_spot_daily p ON p.day=date(l.day,'-7 days')
)
SELECT day AS phoenix_date, observed_at, spot AS active_paid, net_seven_days,
  gap, full_days_left, round(7.0*gap/nullif(full_days_left,0),2) AS weekly_net_needed,
  (SELECT count(*) FROM wall_referrals WHERE active=1 AND first_paid_at IS NOT NULL
    AND refunded=0 AND disqualified=0) AS tracked_active_paid_referrals
FROM progress;
