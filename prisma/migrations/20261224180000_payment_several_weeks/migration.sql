-- One payment can pay several weeks: "chargeId" is the first, these the rest.
ALTER TABLE "Payment" ADD COLUMN "extraChargeIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
