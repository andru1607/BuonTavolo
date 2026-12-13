"""Download the offline preview reminder and verify its event and alarm."""
import os
import runpy
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 820}, service_workers="block")
    page.route("**/*", serve)
    page.clock.set_fixed_time("2027-01-10T12:30:00Z")
    page.goto("https://gooddiner.test/?gd_preview=customer")
    assert page.evaluate("GD.client() === null")
    page.locator('[data-action="booking-notices"]:visible').first.press("Enter")
    button = page.get_by_role("button", name="Calendario", exact=True)
    venue = "Caffè demo 🍽 " * 12
    page.evaluate("name => GD.state.bookings[0].restaurant_name = name", venue)
    with page.expect_download(timeout=3000) as pending:
        button.press("Enter")
    download = pending.value
    assert download.suggested_filename == "gooddiner-prenotazione.ics"
    contents = download.path().read_bytes()
    physical_lines = contents.split(b"\r\n")
    longest = max(map(len, physical_lines))
    assert longest <= 75, f"Calendar line has {longest} bytes"
    for line in physical_lines:
        line.decode("utf-8")
    lines = contents.replace(b"\r\n ", b"").decode("utf-8").splitlines()
    assert "SUMMARY:GoodDiner · " + venue in lines
    assert "DTSTART:20270111T123000Z" in lines
    assert "UID:" + button.get_attribute("data-id") + "@gooddiner" in lines
    assert "BEGIN:VALARM" in lines and "TRIGGER:-PT2H" in lines
    assert lines[0] == "BEGIN:VCALENDAR" and lines[-1] == "END:VCALENDAR"
    page.evaluate("GD.state.bookings[0].status = 'cancelled'")
    button.press("Enter")
    expect(page.get_by_text("Promemoria disponibile solo per prenotazioni confermate e future.", exact=True)).to_be_visible()
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 1280):
            check(browser, width)
            print("PASS", width)
        browser.close()
