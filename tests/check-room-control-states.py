"""Verify the restaurant room's active zone, layout and filter in the accessibility tree."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def selected(page, action, value):
    group = page.locator(f'[data-action="{action}"]')
    expect(group.and_(page.get_by_role("button", pressed=True))).to_have_count(1)
    expect(page.locator(f'[data-action="{action}"][data-id="{value}"]')).to_have_attribute("aria-pressed", "true")
    expect(group.and_(page.get_by_role("button", pressed=False))).to_have_count(group.count() - 1)


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 820}, service_workers="block")
    page.set_default_timeout(4000)
    page.route("**/*", serve)
    page.goto("https://gooddiner.test/?gd_preview=merchant")
    nav = page.locator(".mobile-nav:visible, .top-nav:visible").first
    nav.locator('[data-section="bookings"]').press("Enter")
    page.locator('[data-action="room-open"]').first.press("Enter")
    assert page.evaluate("GD.client() === null")
    selected(page, "room-view-mode", "map")
    page.locator('[data-action="room-view-mode"][data-id="list"]').press("Enter")
    selected(page, "room-view-mode", "list")
    expect(page.locator('[data-action="room-view-mode"][aria-pressed="true"]')).to_be_focused()
    selected(page, "room-filter", "all")
    for value in ("free", "reserved", "occupied", "all"):
        page.locator(f'[data-action="room-filter"][data-id="{value}"]').press("Enter")
        selected(page, "room-filter", value)
        expect(page.locator('[data-action="room-filter"][aria-pressed="true"]')).to_be_focused()
    zones = page.locator('[data-action="room-zone"]').evaluate_all("els => els.map(el => el.dataset.id)")
    assert zones
    for zone in zones:
        page.get_by_role("button", name=zone, exact=True).press("Enter")
        selected(page, "room-zone", zone)
    page.locator('[data-action="room-view-mode"][data-id="map"]').press("Enter")
    selected(page, "room-view-mode", "map")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 1280):
            check(browser, width)
            print("PASS", width)
        browser.close()
