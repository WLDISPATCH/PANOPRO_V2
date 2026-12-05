from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path
from typing import Any

_XMP_HEADER_READ_BYTES = 2 * 1024 * 1024


def _ratio_to_float(value: Any) -> float:
    if hasattr(value, "num") and hasattr(value, "den"):
        return float(value.num) / float(value.den)
    return float(value)


def _dms_to_decimal(values: Any, ref: str) -> float:
    degrees = _ratio_to_float(values[0])
    minutes = _ratio_to_float(values[1])
    seconds = _ratio_to_float(values[2])
    decimal = degrees + minutes / 60 + seconds / 3600
    if ref in {"S", "W"}:
        decimal *= -1
    return decimal


def _exif_altitude_asl(tags: dict[str, Any]) -> float | None:
    """Return EXIF GPSAltitude in metres above sea level, or None."""
    altitude_tag = tags.get("GPS GPSAltitude")
    if altitude_tag is None:
        return None
    try:
        altitude = _ratio_to_float(altitude_tag.values[0])
    except (AttributeError, IndexError, TypeError, ValueError, ZeroDivisionError):
        return None
    # GPSAltitudeRef: 0 = above sea level, 1 = below sea level.
    ref_tag = tags.get("GPS GPSAltitudeRef")
    ref_values = getattr(ref_tag, "values", None)
    if isinstance(ref_values, (bytes, bytearray, list, tuple)):
        ref = ref_values[0] if ref_values else 0
    else:
        ref = ref_values or 0
    if str(ref).strip() == "1":
        altitude = -altitude
    return altitude


def _parse_float(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        return float(value.strip())
    except ValueError:
        return None


def _extract_xmp_value(raw: str, key: str) -> str | None:
    patterns = (
        rf'{re.escape(key)}="([^"]+)"',
        rf"<{re.escape(key)}>([^<]+)</{re.escape(key)}>",
    )
    for pattern in patterns:
        match = re.search(pattern, raw)
        if match:
            return match.group(1)
    return None


def _apply_xmp_metadata(
    raw: str,
    gps_lat: float | None,
    gps_lon: float | None,
    capture_ts: str | None,
    gps_alt_asl: float | None = None,
) -> tuple[float | None, float | None, str | None, float | None]:
    if gps_lat is None:
        value = _extract_xmp_value(raw, "drone-dji:GpsLatitude") or _extract_xmp_value(
            raw, "exif:GPSLatitude"
        )
        if value is not None:
            gps_lat = float(value)
    if gps_lon is None:
        value = _extract_xmp_value(
            raw, "drone-dji:GpsLongtitude"
        ) or _extract_xmp_value(raw, "drone-dji:GpsLongitude")
        if value is not None:
            gps_lon = float(value)
    if capture_ts is None:
        value = _extract_xmp_value(raw, "xmp:CreateDate") or _extract_xmp_value(
            raw, "photoshop:DateCreated"
        )
        if value:
            capture_ts = value.replace("Z", "+00:00")
    # DJI writes the drone's height above sea level as AbsoluteAltitude
    # (e.g. "+1534.23"). Prefer it over EXIF GPSAltitude when present.
    xmp_altitude = _parse_float(_extract_xmp_value(raw, "drone-dji:AbsoluteAltitude"))
    if xmp_altitude is not None:
        gps_alt_asl = xmp_altitude
    return gps_lat, gps_lon, capture_ts, gps_alt_asl


def read_photo_metadata(path: Path) -> dict[str, Any]:
    import exifread

    gps_lat = None
    gps_lon = None
    capture_ts = None

    with path.open("rb") as handle:
        tags = exifread.process_file(handle, details=False)

    gps_alt_asl = _exif_altitude_asl(tags)

    if "GPS GPSLatitude" in tags and "GPS GPSLongitude" in tags:
        gps_lat = _dms_to_decimal(tags["GPS GPSLatitude"].values, str(tags.get("GPS GPSLatitudeRef", "N")))
        gps_lon = _dms_to_decimal(tags["GPS GPSLongitude"].values, str(tags.get("GPS GPSLongitudeRef", "E")))

    if "EXIF DateTimeOriginal" in tags:
        capture_ts = datetime.strptime(str(tags["EXIF DateTimeOriginal"]), "%Y:%m:%d %H:%M:%S").isoformat()
    elif "Image DateTime" in tags:
        capture_ts = datetime.strptime(str(tags["Image DateTime"]), "%Y:%m:%d %H:%M:%S").isoformat()

    with path.open("rb") as handle:
        raw = handle.read(_XMP_HEADER_READ_BYTES).decode("utf-8", errors="ignore")
    gps_lat, gps_lon, capture_ts, gps_alt_asl = _apply_xmp_metadata(
        raw, gps_lat, gps_lon, capture_ts, gps_alt_asl
    )

    if (
        gps_lat is None
        and gps_lon is None
        and capture_ts is None
        and path.stat().st_size > _XMP_HEADER_READ_BYTES
    ):
        raw = path.read_bytes().decode("utf-8", errors="ignore")
        gps_lat, gps_lon, capture_ts, gps_alt_asl = _apply_xmp_metadata(
            raw, gps_lat, gps_lon, capture_ts, gps_alt_asl
        )

    return {
        "gps_lat": gps_lat,
        "gps_lon": gps_lon,
        "capture_ts": capture_ts,
        # Metres above sea level; None when the file has no altitude.
        "gps_alt_asl": gps_alt_asl,
    }
