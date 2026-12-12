"""Chromium check for booking QR visibility using GoodDiner's local customer preview."""
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {"index.html", "config.js", "turnstile.js", "client-export.js", "qr-core.js",
          "auth-feedback.js", "official.js", "official.css", "design-v2.css", "install.css", "install.js"}


def serve(route):
    url = urlsplit(route.request.url)
    name = url.path.removeprefix("/") or "index.html"
    if url.hostname == "gooddiner.test" and name in ASSETS:
        route.fulfill(path=ROOT / name)
    else:
        route.abort()


def check(browser, width, now, rows, eligible):
    page = browser.new_page(viewport={"width": width, "height": 820}, service_workers="block")
    page.set_default_timeout(5000)
    page.route("**/*", serve)
    page.clock.set_fixed_time(now)
    page.goto("https://gooddiner.test/?gd_preview=customer")
    nav = page.locator("nav.mobile-nav" if width < 600 else "nav.top-nav")
    nav.locator('[data-section="bookings"]').press("Enter")
    page.evaluate("""rows => {
        const s = GD.state;
        s.bookings = rows.map(([id, starts_at, status, arrived_at]) => ({
            ...s.bookings[0], id, restaurant_id: 'fixture-' + id,
            restaurant_name: 'Locale ' + id, starts_at,
            status: status || 'confirmed', arrived_at: arrived_at || null
        }));
    }""", rows)
    page.locator('[data-action="customer-booking-tab"][data-id="history"]').press("Enter")
    buttons = page.locator('[data-action="booking-customer-scan"]')
    actual = buttons.evaluate_all("nodes => nodes.map(n => n.dataset.id).sort()")
    assert actual == sorted(eligible), (width, now, actual)
    chosen = buttons.first.get_attribute("data-id")
    buttons.first.press("Enter")
    assert page.evaluate("GD.state.scannedRestaurantId") == "fixture-" + chosen
    assert page.evaluate("GD.state.marketingCustomer.status") == "none"
    assert page.evaluate("GD.client() === null")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 1280):
            check(browser, width, "2026-12-11T12:00:00Z", [
                ["past", "2026-12-11T08:00:00Z"], ["future", "2026-12-11T14:00:00Z"],
                ["early", "2026-12-11T07:59:59Z"], ["late", "2026-12-11T14:00:01Z"],
                ["pending", "2026-12-11T12:00:00Z", "pending"],
                ["arrived", "2026-12-11T12:00:00Z", "confirmed", "2026-12-11T11:59:00Z"]
            ], ["past", "future"])
            check(browser, width, "2026-12-11T23:15:00Z", [
                ["previous", "2026-12-11T22:59:59Z"], ["today", "2026-12-11T23:00:00Z"]
            ], ["today"])
            print(f"PASS {width}px booking QR intervals and Rome midnight")
        browser.close()
