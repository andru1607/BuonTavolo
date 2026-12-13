"""Measure the public Business header with the real logo and optional stylesheets."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {"business.html", "business.css", "official.css", "design-v2.css",
          "public-navigation.css", "icons/mark.svg"}


def check(browser, width, mode):
    page = browser.new_page(viewport={"width": width, "height": 750}, java_script_enabled=False)
    def serve(route):
        url = urlsplit(route.request.url)
        path = url.path.removeprefix("/")
        skip = (mode == "unstyled" and path.endswith(".css")) or (
            mode == "missing-business" and path == "business.css")
        if url.hostname == "gooddiner.test" and path in ASSETS and not skip:
            route.fulfill(path=ROOT / path)
        else:
            route.abort()
    page.route("**/*", serve)
    page.goto("https://gooddiner.test/business.html")
    logo = page.locator(".business-head .brand img")
    assert logo.evaluate("img => img.complete && img.naturalWidth === 512")
    box = logo.bounding_box()
    assert box and 0 < box["width"] <= 36 and box["height"] == box["width"], (width, mode, box)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (width, mode)
    page.locator('a[href="#richiesta"]').first.press("Enter")
    expect(page.locator("#richiesta")).to_be_focused()
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 1280):
            for mode in ("unstyled", "missing-business", "styled"):
                check(browser, width, mode)
                print("PASS", width, mode)
        browser.close()
