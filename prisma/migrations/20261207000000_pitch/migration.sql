-- Football events: the pitch's size and surface (empty for every other event).
CREATE TYPE "PitchSize" AS ENUM ('big', 'small');
CREATE TYPE "PitchSurface" AS ENUM ('synthetic', 'natural');
ALTER TABLE "Hike" ADD COLUMN "pitchSize" "PitchSize", ADD COLUMN "pitchSurface" "PitchSurface";
