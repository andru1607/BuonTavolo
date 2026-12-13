"""Measure public discovery and installation instructions with enlarged base text."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]


def serve(route):
    url = urlsplit(route.request.url)
    if url.hostname == "gooddiner.test" and url.path in (
        "/scopri.html", "/install.js", "/install.css", "/public-navigation.css"
    ):
        route.fulfill(path=root / url.path[1:])
    else:
        route.abort()


def check(browser, width, size):
    page = browser.new_page(viewport={"width": width, "height": 750}, service_workers="block")
    page.route("**/*", serve)
    page.goto("https://gooddiner.test/scopri.html")
    page.add_style_tag(content=f":root {{font-size:{size}px}}")
    overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert overflow <= 1, (width, size, "overflow", overflow)
    page.locator("[data-gd-install]").press("Enter")
    dialog = page.get_by_role("dialog", name="Installa GoodDiner")
    assert dialog.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), (width, size, "dialog")
    dialog.get_by_role("button", name="Ho capito").press("Enter")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 768):
            for size in (16, 24, 32):
                check(browser, width, size)
                print("PASS", width, size)
        browser.close()
