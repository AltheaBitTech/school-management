-- Retired stops keep their assignment history; stops can also carry a drop-off time.
ALTER TABLE "TransportStop" ADD COLUMN "dropTime" TEXT;
ALTER TABLE "TransportStop" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
