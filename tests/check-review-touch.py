"""Tap visible score tiles in an offline merchant preview."""
import os
from pathlib import Path
import runpy

from playwright.sync_api import sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, device, viewport):
    context = browser.new_context(**{**device, "viewport": viewport, "screen": viewport,
                                     "service_workers": "block"})
    page = context.new_page()
    page.set_default_timeout(5000)
    page.route("**/*", serve)
    page.route("https://gooddiner.test/config.js", lambda route: route.fulfill(
        content_type="application/javascript",
        body="window.GOODDINER_PUBLIC_CONFIG={personalReviewsEnabled:true,structuredReviewsEnabled:true};"))
    page.goto("https://gooddiner.test/?gd_preview=merchant")
    page.locator('.mobile-nav [data-section="visits"]').tap()
    page.locator('[data-action="review"]:visible').first.tap()
    assert page.evaluate("GD.client() === null")
    for key, value in (("courtesy", 8), ("punctuality", 9), ("behavior", 7)):
        radio = page.locator(f'#review-form input[name="{key}"][value="{value}"]')
        tile = radio.locator("xpath=following-sibling::span[1]")
        tile.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        box = tile.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        hit = page.evaluate("([x,y]) => document.elementFromPoint(x,y).tagName", [x, y])
        page.touchscreen.tap(x, y)
        assert radio.is_checked(), (key, value, hit)
        print(f'{viewport["width"]} {key}={value} hit={hit}')
    assert page.locator("#gd-review-selected").inner_text() == "Voto complessivo: 8/10"
    context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for model, w, h in (("iPhone 13", 320, 568), ("iPhone 13", 390, 844),
                            ("Pixel 7", 360, 800), ("Pixel 7", *pw.devices["Pixel 7"]["viewport"].values())):
            check(browser, pw.devices[model], {"width": w, "height": h})
        browser.close()
