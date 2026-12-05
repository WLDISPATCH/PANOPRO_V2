-- Pano altitude above sea level in the shared pano registry (PANO PRO 2.9.4).
--
-- Smart Export sends each pano's altitude (metres above sea level, read from
-- DJI AbsoluteAltitude or EXIF GPSAltitude) to pano_registry.gps_alt_asl.
-- Run this once in the Supabase SQL editor for the project that holds
-- pano_registry. Safe to run more than once.
--
-- Until it is run, PANO PRO keeps exporting and simply leaves the altitude
-- out of the registry.

alter table public.pano_registry
    add column if not exists gps_alt_asl double precision;

comment on column public.pano_registry.gps_alt_asl
    is 'Pano altitude in metres above sea level (NULL when the file had none).';

-- Tell the Supabase API about the new column right away.
notify pgrst, 'reload schema';
