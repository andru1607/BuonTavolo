"""Offline Chromium regression for the customer preview's alternative-date checkout."""
from datetime import date, timedelta
import os
from pathlib import Path
import runpy

from playwright.sync_api import sync_playwright

preview = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))


def check(browser, width, party, offset):
    page = browser.new_page(viewport={"width": width, "height": 820}, service_workers="block")
    page.set_default_timeout(4000)
    page.route("**/*", preview["serve"])
    today = date(2026, 12, 31)
    day = today + timedelta(days=offset)
    page.clock.set_fixed_time("2026-12-31T20:00:00Z")
    page.goto("https://gooddiner.test/?gd_preview=customer")
    nav = page.locator("nav.mobile-nav" if width < 600 else "nav.top-nav")
    nav.locator('[data-section="bookings"]').press("Enter")
    # Seed an empty availability response without using a live restaurant.
    page.evaluate("""([day,party]) => {
        const s=GD.state;
        s.bookingVenue={id:'fixture-venue', name:'Locale fittizio', max_party:12};
        s.bookingDraft={day, party, name:'Cliente fittizio', voucher:''};
        s.bookingSlots=[];
        GD.render();
    }""", [day.isoformat(), party])
    form = page.locator("#booking-create-form")
    search = form.locator('[value="alternatives"]')
    original = page.evaluate("GD.state.bookings.map(b => b.id)")
    assert page.evaluate("GD.client() === null")
    if offset == 90:
        assert form.is_visible() and search.count() == 0
        assert form.locator('[name="day"]').input_value() == day.isoformat()
    else:
        search.press("Enter")
        assert form.locator('[name="day"]').input_value() == (day + timedelta(days=1)).isoformat()
        assert form.locator('[name="party"]').input_value() == str(party)
        assert page.evaluate("GD.state.bookingVenue.id") == "fixture-venue"
        slots = form.locator('input[name="slot"]')
        assert slots.count() > 0 and form.locator('[name="slot"]:checked').count() == 0
        slots.first.check()
        label = "Prenota ora" if party <= 8 else "Richiedi prenotazione"
        assert form.get_by_role("button", name=label, exact=True).is_visible()
    assert page.evaluate("GD.state.bookings.map(b => b.id)") == original
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 1280):
            for party, offset in ((8, 0), (9, 89), (2, 90)):
                check(browser, width, party, offset)
                print(f"PASS width={width} party={party} offset={offset}")
        browser.close()
