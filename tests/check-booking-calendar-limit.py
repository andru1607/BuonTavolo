"""Verify the booking horizon counts calendar days in Rome on either side of DST."""
import os
import runpy
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, now, zone):
    page = browser.new_page(viewport={"width": 390, "height": 844},
                            timezone_id=zone, service_workers="block")
    page.route("**/*", serve)
    page.clock.set_fixed_time(now)
    page.goto("https://gooddiner.test/?gd_preview=customer")
    page.locator('.mobile-nav [data-section="bookings"]').click()
    today = datetime.fromisoformat(now).astimezone(ZoneInfo("Europe/Rome")).date()
    limit = today + timedelta(days=90)
    page.evaluate("""day => {
        GD.state.bookingVenue = {id:'fixture', name:'Locale fittizio', max_party:12};
        GD.state.bookingDraft = {day, party:2, name:'Cliente fittizio', voucher:''};
        GD.state.bookingSlots = [];
        GD.render();
    }""", (limit - timedelta(days=1)).isoformat())
    assert page.evaluate("GD.client() === null")
    form = page.locator("#booking-create-form")
    field = form.locator('[name="day"]')
    actual = field.get_attribute("max")
    assert actual == limit.isoformat(), (now, zone, actual, limit.isoformat())
    assert field.get_attribute("min") == today.isoformat()
    form.locator('[value="alternatives"]').click()
    cutoff = datetime.fromisoformat(now) + timedelta(days=90)
    def allowed(labels):
        return [label for label in labels if datetime.fromisoformat(
            f"{limit}T{label}").replace(tzinfo=ZoneInfo("Europe/Rome")) <= cutoff]
    alternatives = allowed(["19:00", "19:30"])
    expected_day = limit if alternatives else limit - timedelta(days=1)
    assert field.input_value() == expected_day.isoformat()
    assert form.locator(".gd-slot span").all_text_contents() == alternatives
    field.fill(limit.isoformat())
    form.get_by_role("button", name="Vedi disponibilità").click()
    assert form.locator(".gd-slot span").all_text_contents() == allowed(
        ["19:00", "19:30", "20:00", "20:30"])
    assert field.evaluate("e => e.validity.valid")
    field.fill((limit + timedelta(days=1)).isoformat())
    assert field.evaluate("e => e.validity.rangeOverflow")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for now in ("2027-03-01T22:30:00Z", "2027-09-30T22:30:00Z", "2026-12-31T12:00:00Z",
                    "2027-07-01T17:00:00Z", "2027-07-01T16:59:59Z"):
            for zone in ("Europe/Rome", "America/New_York"):
                check(browser, now, zone)
                print("PASS", now, zone)
        browser.close()
