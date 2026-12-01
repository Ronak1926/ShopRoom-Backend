
-- CreateTable
CREATE TABLE "WelcomeOffer" (
    "roomId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL,
    "terms" TEXT,
    "validDays" INTEGER NOT NULL DEFAULT 14,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WelcomeOffer_pkey" PRIMARY KEY ("roomId")
);

-- CreateTable
CREATE TABLE "WelcomeCoupon" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "terms" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "redeemedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WelcomeCoupon_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WelcomeCoupon_code_key" ON "WelcomeCoupon"("code");

-- CreateIndex
CREATE INDEX "WelcomeCoupon_roomId_createdAt_idx" ON "WelcomeCoupon"("roomId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "WelcomeCoupon_customerId_idx" ON "WelcomeCoupon"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "WelcomeCoupon_roomId_customerId_key" ON "WelcomeCoupon"("roomId", "customerId");

-- AddForeignKey
ALTER TABLE "WelcomeOffer" ADD CONSTRAINT "WelcomeOffer_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WelcomeCoupon" ADD CONSTRAINT "WelcomeCoupon_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WelcomeCoupon" ADD CONSTRAINT "WelcomeCoupon_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

