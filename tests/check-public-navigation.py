"""Offline regression for navigation and installation help on GoodDiner's public pages."""
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://gooddiner.test"
ASSETS = {"index.html", "scopri.html", "install.js", "install.css", "official.css", "design-v2.css"}


def check(browser, width, mode):
    context = browser.new_context(viewport={"width": width, "height": 750},
                                  java_script_enabled=mode != "noscript", service_workers="block")

    def serve(route):
        url = urlsplit(route.request.url)
        path = url.path.removeprefix("/") or "index.html"
        if url.hostname != "gooddiner.test" or path not in ASSETS:
            route.abort()
        elif mode == "script-error" and path == "install.js":
            route.abort()
        else:
            route.fulfill(path=ROOT / path)

    context.route("**/*", serve)
    page = context.new_page()
    page.set_default_timeout(3000)
    if mode == "noscript":
        page.goto(ORIGIN)
        page.get_by_role("link", name="sito ufficiale di GoodDiner").click()
    else:
        page.goto(ORIGIN + "/scopri.html")
    expect(page).to_have_url(ORIGIN + "/scopri.html")
    install = page.locator("[data-gd-install]")
    install.press("Enter")
    if mode == "dialog":
        dialog = page.get_by_role("dialog", name="Installa GoodDiner")
        expect(dialog).to_be_visible()
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        expect(install).to_be_focused()
        expect(page).to_have_url(ORIGIN + "/scopri.html")
    else:
        expect(page).to_have_url(ORIGIN + "/scopri.html#installazione")
        heading = page.get_by_role("heading", name="Come si scarica GoodDiner?")
        expect(heading).to_be_in_viewport()
        expect(heading).to_be_focused()
        expect(heading.locator("+ p")).to_contain_text("Android")
        expect(heading.locator("+ p")).to_contain_text("iPhone")
    context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 1280):
            for mode in ("noscript", "script-error", "dialog"):
                check(browser, width, mode)
                print(f"PASS {width}px {mode}")
        browser.close()
