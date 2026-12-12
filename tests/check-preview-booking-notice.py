"""Verify the customer demo respects the minimum booking notice on the service day."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, now, zone, expected):
    page = browser.new_page(viewport={"width": 390, "height": 844},
                            timezone_id=zone, service_workers="block")
    page.route("**/*", serve)
    page.clock.set_fixed_time(now)
    page.goto("https://gooddiner.test/?gd_preview=customer")
    page.locator('.mobile-nav [data-section="bookings"]').click()
    page.evaluate("""() => {
        GD.state.bookingVenue = {id:'fixture', name:'Locale fittizio', max_party:12};
        GD.state.bookingDraft = {day:'2027-07-01', party:2, name:'Cliente fittizio', voucher:''};
        GD.state.bookingSlots = null;
        GD.render();
    }""")
    assert page.evaluate("GD.client() === null")
    form = page.locator("#booking-create-form")
    form.get_by_role("button", name="Vedi disponibilità").click()
    actual = form.locator(".gd-slot span").all_text_contents()
    assert actual == expected, (now, zone, actual, expected)
    if not expected:
        assert form.locator('[value="alternatives"]').is_visible()
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for zone in ("Europe/Rome", "America/New_York"):
            for now, expected in (
                ("2027-07-01T16:45:00Z", ["19:00", "19:30", "20:00", "20:30"]),
                ("2027-07-01T16:45:01Z", ["19:30", "20:00", "20:30"]),
                ("2027-07-01T18:15:00Z", ["20:30"]),
                ("2027-07-01T18:15:01Z", []),
            ):
                check(browser, now, zone, expected)
                print("PASS", now, zone)
        browser.close()
