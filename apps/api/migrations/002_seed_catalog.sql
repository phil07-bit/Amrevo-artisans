-- Launch catalogue. Fees are PLACEHOLDER pesewas amounts: replace with bands from the concierge pilot.
INSERT INTO categories (id, name) VALUES
  ('plumbing','Plumbing'), ('electrical','Electrical'), ('ac','AC servicing'),
  ('appliances','Appliances'), ('carpentry','Carpentry');

INSERT INTO services (category_id, tier, callout_fee, band_min, band_max, min_level)
SELECT c.id, t.tier, t.callout_fee, t.band_min, t.band_max, t.min_level
FROM categories c CROSS JOIN (VALUES
  ('quick_fix',  4000,  6000, 15000, 'probation'),
  ('standard',   6000, 15000, 45000, 'verified'),
  ('inspection', 10000,    0,  NULL, 'verified')
) AS t(tier, callout_fee, band_min, band_max, min_level);
