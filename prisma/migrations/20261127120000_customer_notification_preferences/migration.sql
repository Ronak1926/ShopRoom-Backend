-- Customer push preferences: quiet hours (local minutes, with the UTC offset to read them in) and a distance limit for location based offers.
ALTER TABLE "Customer"
  ADD COLUMN "quietStartMin" INTEGER,
  ADD COLUMN "quietEndMin" INTEGER,
  ADD COLUMN "utcOffsetMin" INTEGER,
  ADD COLUMN "maxOfferRadiusKm" INTEGER;
