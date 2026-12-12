"""Verify native keyboard selection and an in-memory merchant review in mobile Chromium."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, device, width):
    context = browser.new_context(**{**device, "viewport": {**device["viewport"], "width": width},
                                     "service_workers": "block"})
    page = context.new_page()
    page.set_default_timeout(4000)
    page.route("**/*", serve)
    page.route("https://gooddiner.test/config.js", lambda route: route.fulfill(
        content_type="application/javascript",
        body="window.GOODDINER_PUBLIC_CONFIG={personalReviewsEnabled:true,structuredReviewsEnabled:true};"))
    page.goto("https://gooddiner.test/?gd_preview=merchant")
    page.locator('.mobile-nav [data-section="visits"]').click()
    page.locator('[data-action="review"]:visible').first.click()
    assert page.evaluate("GD.client() === null")
    initial = page.evaluate("GD.state.reviews.length")
    form = page.locator("#review-form")
    for key, value in (("courtesy", 8), ("punctuality", 9), ("behavior", 7)):
        radios = form.locator(f'input[name="{key}"]')
        assert radios.count() == 10
        previous = form.locator(f'input[name="{key}"][value="{value - 1}"]')
        previous.check()
        previous.press("ArrowRight")
        chosen = form.locator(f'input[name="{key}"][value="{value}"]')
        assert chosen.is_checked() and chosen.evaluate("el => el === document.activeElement")
    assert page.locator("#gd-review-selected").inner_text() == "Voto complessivo: 8/10"
    assert page.evaluate("GD.state.reviews.length") == initial
    form.locator('textarea[name="comment"]').fill("Commento fittizio di collaudo.")
    form.locator('button[type="submit"]').press("Enter")
    assert page.evaluate("""initial => GD.client() === null && GD.state.reviews.length === initial + 1 &&
        GD.state.reviews.some(r => r.status === 'pending' && r.courtesy_score === 8 &&
        r.punctuality_score === 9 && r.behavior_score === 7)""", initial)
    context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for model, width in (("iPhone 13", 320), ("iPhone 13", 390), ("Pixel 7", 360), ("Pixel 7", 412)):
            check(browser, pw.devices[model], width)
            print("PASS", model, width)
        browser.close()
