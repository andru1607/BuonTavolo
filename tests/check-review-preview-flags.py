"""Verify merchant preview controls against the loaded flags, without submitting reviews."""
import os
import runpy
from pathlib import Path

from playwright.sync_api import sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name("check-booking-presence-window.py")))["serve"]


def check(browser, width, config):
    context = browser.new_context(viewport={"width": width, "height": 800}, service_workers="block")
    page = context.new_page()
    page.set_default_timeout(4000)
    page.route("**/*", serve)
    if config is not None:
        page.route("https://gooddiner.test/config.js", lambda route: route.fulfill(
            content_type="application/javascript", body="window.GOODDINER_PUBLIC_CONFIG=" + config))
    page.goto("https://gooddiner.test/?gd_preview=merchant")
    assert page.evaluate("GD.client() === null")
    enabled, structured = page.evaluate("""() => {
        const c = window.GOODDINER_PUBLIC_CONFIG;
        return [c.personalReviewsEnabled === true, c.structuredReviewsEnabled === true];
    }""")
    page.locator('.mobile-nav [data-section="visits"]').click()
    trigger = page.locator('[data-action="review"]:visible')
    if enabled:
        trigger.first.click()
        form = page.locator("#review-form")
        assert form.is_visible()
        for name in ("courtesy", "punctuality", "behavior"):
            assert form.locator(f'input[name="{name}"]').count() == (10 if structured else 0)
        assert form.locator('input[name="rating"]').count() == (0 if structured else 10)
        assert form.locator("input:checked").count() == 0
    else:
        assert trigger.count() == 0
        assert page.locator("#review-form").count() == 0
    print(width, "repository" if config is None else config, enabled, structured, "PASS")
    context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390):
            for config in (None, "{}", '{"structuredReviewsEnabled":true}',
                           '{"personalReviewsEnabled":true,"structuredReviewsEnabled":true}'):
                check(browser, width, config)
        browser.close()
