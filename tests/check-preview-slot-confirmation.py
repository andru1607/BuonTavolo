"""Recheck booking availability when the customer confirms after a delay."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, party, now, remaining):
    page = browser.new_page(viewport={"width": 390, "height": 844}, service_workers="block")
    page.route("**/*", serve)
    page.clock.set_fixed_time("2027-07-01T16:44:00Z")
    page.goto("https://gooddiner.test/?gd_preview=customer")
    page.locator('.mobile-nav [data-section="bookings"]').click()
    before = page.evaluate("""party => {
        const s = GD.state;
        s.bookingVenue = {id:'fixture', name:'Locale fittizio', max_party:12};
        s.bookingDraft = {day:'2027-07-01', party, name:'Cliente fittizio', voucher:''};
        s.bookingSlots = null;
        GD.render();
        return s.bookings.length;
    }""", party)
    assert page.evaluate("GD.client() === null")
    form = page.locator("#booking-create-form")
    form.get_by_role("button", name="Vedi disponibilità").click()
    form.locator('input[name="slot"]').first.check()
    page.clock.set_fixed_time(now)
    form.get_by_role("button", name="Prenota ora" if party <= 8 else "Richiedi prenotazione").click()
    if remaining is None:
        assert page.evaluate("GD.state.bookings.length") == before + 1
        assert page.evaluate("GD.state.bookings[0].status") == ("confirmed" if party <= 8 else "pending")
    else:
        assert page.evaluate("GD.state.bookings.length") == before
        assert form.locator(".gd-slot span").all_text_contents() == remaining
        assert form.locator('input[name="slot"]:checked').count() == 0
        assert form.locator('[name="party"]').input_value() == str(party)
        if not remaining:
            assert form.locator('[value="alternatives"]').is_visible()
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for party in (8, 9):
            for now, remaining in (("2027-07-01T16:45:00Z", None),
                                   ("2027-07-01T16:45:01Z", ["19:30", "20:00", "20:30"]),
                                   ("2027-07-01T18:15:01Z", [])):
                check(browser, party, now, remaining)
                print("PASS", party, now)
        browser.close()
