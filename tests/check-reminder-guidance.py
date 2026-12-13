"""Check reminder actions and guidance for synthetic bookings in both roles."""
import os
import runpy
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, side, width):
    page = browser.new_page(viewport={"width": width, "height": 820}, service_workers="block")
    page.route("**/*", serve)
    page.goto(f"https://gooddiner.test/?gd_preview={side}")
    assert page.evaluate("GD.client() === null")
    page.evaluate("""() => {
        GD.state.bookingNotices.reminders = [{
            id: 'fixture', restaurant_name: 'Locale di prova', party: 2,
            starts_at: new Date(Date.now() + 3600000).toISOString(), status: 'confirmed'
        }];
    }""")
    page.locator('[data-action="booking-notices"]:visible').first.press("Enter")
    panel = page.locator("section").filter(has=page.get_by_role("heading", name="Prossime 24 ore"))
    expect(panel.get_by_role("button", name="Apri prenotazione")).to_be_visible()
    if side == "customer":
        expect(panel.get_by_role("button", name="Calendario")).to_be_visible()
        expect(panel).to_contain_text("calendario")
    else:
        expect(panel.get_by_role("button", name="Calendario")).to_have_count(0)
        expect(panel).not_to_contain_text("calendario")
        expect(panel).to_contain_text("agenda")
    page.evaluate("GD.state.bookingNotices.reminders = []")
    page.get_by_role("button", name="Non lette", exact=True).press("Enter")
    expect(panel).to_contain_text("Nessun promemoria")
    expect(panel).not_to_contain_text("Apri la prenotazione")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for side in ("merchant", "customer"):
            for width in (320, 390, 1280):
                check(browser, side, width)
                print("PASS", side, width)
        browser.close()
