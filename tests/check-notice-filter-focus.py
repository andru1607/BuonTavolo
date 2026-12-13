"""Keyboard focus survives a notification filter change in either preview."""
import os
import runpy
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, side, width):
    page = browser.new_page(viewport={"width": width, "height": 820}, service_workers="block")
    page.set_default_timeout(3000)
    page.route("**/*", serve)
    page.goto(f"https://gooddiner.test/?gd_preview={side}")
    page.locator('[data-action="booking-notices"]:visible').first.press("Enter")
    assert page.evaluate("GD.client() === null")
    for value, key in (("unread", "Enter"), ("all", "Space")):
        button = page.locator(f'[data-action="notice-filter"][data-id="{value}"]')
        button.press(key)
        expect(button).to_have_attribute("aria-pressed", "true")
        expect(button).to_be_focused()
        expect(page.locator('[data-action="notice-filter"][aria-pressed="false"]')).to_have_count(1)
    activity = page.locator("section").filter(has=page.get_by_role("heading", name="Attività GoodDiner", exact=True))
    bookings = page.locator("section").filter(has=page.get_by_role("heading", name="Prenotazioni", exact=True))
    unread = page.get_by_role("button", name="Non lette", exact=True)
    all_notices = page.get_by_role("button", name="Tutte", exact=True)
    expect(bookings.locator("article")).to_have_count(2)
    unread.press("Enter")
    expect(bookings.locator("article")).to_have_count(1)
    expect(activity.locator("article")).to_have_count(1)
    page.get_by_role("button", name="Segna tutte come lette").press("Enter")
    expect(bookings.locator("article")).to_have_count(0)
    expect(activity.locator("article")).to_have_count(0)
    expect(activity.get_by_text("Nessuna attività non letta", exact=True)).to_be_visible()
    all_notices.press("Enter")
    expect(bookings.locator("article")).to_have_count(2)
    expect(activity.locator("article")).to_have_count(1)
    expect(activity.get_by_text("Nuova", exact=True)).to_have_count(0)
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for side in ("customer", "merchant"):
            for width in (320, 390, 1280):
                check(browser, side, width)
                print("PASS", side, width)
        browser.close()
