"""Check restaurant landing page headings and request navigation with enlarged text."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {"business.html", "business.css", "official.css", "design-v2.css", "public-navigation.css"}


def serve(route):
    url = urlsplit(route.request.url)
    name = url.path.removeprefix("/")
    if url.hostname == "gooddiner.test" and name in ASSETS:
        route.fulfill(path=ROOT / name)
    else:
        route.abort()


def check(browser, width, size):
    page = browser.new_page(viewport={"width": width, "height": 750}, service_workers="block")
    page.route("**/*", serve)
    page.goto("https://gooddiner.test/business.html")
    page.add_style_tag(content=f":root {{font-size:{size}px}}")
    clipped = page.locator("main h1, main h2").evaluate_all("""headings => headings.filter(el =>
        el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > innerWidth + 1
    ).map(el => [el.textContent, el.scrollWidth, el.clientWidth])""")
    assert not clipped, (width, size, clipped)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (width, size)
    for link in page.locator('a[href="#richiesta"]').all():
        link.press("Enter")
        expect(page.locator("#richiesta")).to_be_focused()
        expect(page.locator("#richiesta")).to_be_in_viewport()
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 600, 820):
            for size in (16, 24, 32):
                check(browser, width, size)
                print("PASS", width, size)
        browser.close()
