from __future__ import annotations

import json
import unittest
from unittest.mock import patch

from pano_namer.services import pano_registry
from pano_namer.services.shared_naming import (
    SharedNamingSettings,
    SharedNamingUnavailableError,
)

SETTINGS = SharedNamingSettings(
    enabled=True, supabase_url="https://x.supabase.co", supabase_anon_key="k"
)
# What PostgREST returns when the table has no such column yet.
MISSING_COLUMN_BODY = json.dumps(
    {
        "code": "PGRST204",
        "message": "Could not find the 'gps_alt_asl' column of 'pano_registry' in the schema cache",
    }
).encode("utf-8")


def _row(altitude: float | None = 1534.23) -> dict:
    return pano_registry.registry_row_for_photo(
        original_name="DJI_0001_PANO.jpg",
        gps_lat=57.0,
        gps_lon=-111.0,
        capture_ts="2026-03-14T12:00:00",
        final_name="260314_OPTA_001.jpg",
        computer_name="PC-A",
        gps_alt_asl=altitude,
    )


class RegistryAltitudeTests(unittest.TestCase):
    def test_registry_row_includes_altitude(self) -> None:
        self.assertEqual(_row()["gps_alt_asl"], 1534.23)

    def test_register_sends_altitude(self) -> None:
        sent: list[list[dict]] = []

        def fake_request(method, url, headers, body):
            sent.append(json.loads(body))
            return 201, b""

        with patch.object(pano_registry, "_request", side_effect=fake_request):
            pano_registry.register_panos(SETTINGS, [_row()])

        self.assertEqual(len(sent), 1)
        self.assertEqual(sent[0][0]["gps_alt_asl"], 1534.23)

    def test_register_retries_without_altitude_when_column_missing(self) -> None:
        sent: list[list[dict]] = []

        def fake_request(method, url, headers, body):
            payload = json.loads(body)
            sent.append(payload)
            if "gps_alt_asl" in payload[0]:
                return 400, MISSING_COLUMN_BODY
            return 201, b""

        with patch.object(pano_registry, "_request", side_effect=fake_request):
            pano_registry.register_panos(SETTINGS, [_row()])

        self.assertEqual(len(sent), 2)
        self.assertNotIn("gps_alt_asl", sent[1][0])
        self.assertEqual(sent[1][0]["original_name"], "DJI_0001_PANO.jpg")

    def test_other_bad_requests_still_fail_without_retry(self) -> None:
        calls = []

        def fake_request(method, url, headers, body):
            calls.append(body)
            return 400, b'{"message": "something else"}'

        with patch.object(pano_registry, "_request", side_effect=fake_request):
            with self.assertRaises(SharedNamingUnavailableError):
                pano_registry.register_panos(SETTINGS, [_row()])
        self.assertEqual(len(calls), 1)


if __name__ == "__main__":
    unittest.main()
