"""Check the rolling 24-hour reminder list across both Rome clock changes."""
import os
import runpy
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, side, instant):
    page = browser.new_page(viewport={"width": 390, "height": 844},
                            timezone_id="Europe/Rome", service_workers="block")
    page.route("**/*", serve)
    page.clock.set_fixed_time(instant)
    page.goto(f"https://gooddiner.test/?gd_preview={side}")
    assert page.evaluate("GD.client() === null")
    page.evaluate("""() => {
        const now = Date.now(), day = 86400000;
        const rows = [
            ["exact-limit", day, "confirmed"],
            ["outside", day + 1, "confirmed"],
            ["past", -1, "confirmed"],
            ["now", 0, "confirmed"],
            ["cancelled", 3600000, "cancelled"],
            ["pending", 3600000, "pending"],
            ["inside", day - 1, "confirmed"],
            ["upcoming", 1, "confirmed"]
        ];
        GD.state.bookingNotices.reminders = rows.map(([id, offset, status]) => ({
            id, restaurant_name: "Locale demo " + id, starts_at: new Date(now + offset).toISOString(),
            status, party: 2
        }));
    }""")
    page.locator('[data-action="booking-notices"]:visible').first.press("Enter")
    panel = page.locator("section").filter(has=page.get_by_role("heading", name="Prossime 24 ore"))
    expect(panel.locator("article strong")).to_have_text([
        "Locale demo upcoming", "Locale demo inside", "Locale demo exact-limit"
    ])
    expect(panel.get_by_role("button", name="Calendario")).to_have_count(3 if side == "customer" else 0)
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for instant in ("2027-03-27T12:00:00Z", "2027-10-30T12:00:00Z"):
            for side in ("customer", "merchant"):
                check(browser, side, instant)
                print("PASS", side, instant)
        browser.close()
