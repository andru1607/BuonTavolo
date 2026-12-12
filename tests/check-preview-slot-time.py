"""Check the first advertised slot and the stored instant across Rome clock changes."""
import os
import runpy
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, day, device_zone):
    page = browser.new_page(viewport={"width": 390, "height": 844},
                            timezone_id=device_zone, service_workers="block")
    page.route("**/*", serve)
    page.clock.set_fixed_time(day + "T10:00:00Z")
    page.goto("https://gooddiner.test/?gd_preview=customer")
    page.locator('.mobile-nav [data-section="bookings"]').click()
    page.evaluate("""day => {
        GD.state.bookingVenue = {id:'fixture', name:'Locale fittizio', max_party:12};
        GD.state.bookingDraft = {day, party:2, name:'Cliente fittizio', voucher:''};
        GD.state.bookingSlots = null;
        GD.render();
    }""", day)
    assert page.evaluate("GD.client() === null")
    form = page.locator("#booking-create-form")
    form.get_by_role("button", name="Vedi disponibilità").click()
    displayed = form.locator(".gd-first-slot strong").inner_text()
    assert displayed == "19:00", (day, device_zone, displayed)
    slots = form.locator(".gd-slot input")
    assert slots.count() == 4
    for radio, label in zip(slots.all(), ("19:00", "19:30", "20:00", "20:30")):
        instant = datetime.fromisoformat(radio.input_value())
        assert instant.astimezone(ZoneInfo("Europe/Rome")).strftime("%Y-%m-%d %H:%M") == day + " " + label
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for day in ("2027-03-27", "2027-03-28", "2027-10-30", "2027-10-31"):
            for device_zone in ("Europe/Rome", "America/New_York"):
                check(browser, day, device_zone)
                print("PASS", day, device_zone)
        browser.close()
