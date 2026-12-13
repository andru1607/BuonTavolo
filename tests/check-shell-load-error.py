"""Simulate a missing app module and verify the keyboard route to the public site."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {"index.html", "scopri.html", "install.js", "install.css", "official.css",
          "design-v2.css", "public-navigation.css"}


def check(browser, width, mode):
    page = browser.new_page(viewport={"width": width, "height": 750}, service_workers="block",
                            java_script_enabled=mode != "noscript")
    def serve(route):
        url = urlsplit(route.request.url)
        path = url.path.removeprefix("/") or "index.html"
        if mode == "scripts-unavailable" and path.endswith(".js"):
            route.abort()
        elif url.hostname == "gooddiner.test" and path in ASSETS:
            route.fulfill(path=ROOT / path)
        elif url.hostname == "gooddiner.test" and path == "official.js" and mode == "module-ok":
            route.fulfill(content_type="text/javascript", body="document.querySelector('#app').textContent='Fixture pronta';")
        else:
            route.abort()
    page.route("**/*", serve)
    page.goto("https://gooddiner.test/")
    if mode == "module-ok":
        expect(page.locator("#app")).to_have_text("Fixture pronta")
        expect(page.get_by_role("link", name="Apri il sito pubblico")).to_have_count(0)
    else:
        if mode == "module-error":
            expect(page.get_by_role("heading", name="Impossibile caricare l’app")).to_be_visible(timeout=1500)
        page.keyboard.press("Tab")
        link = page.get_by_role("link", name="Apri il sito pubblico" if mode != "noscript" else "sito ufficiale di GoodDiner")
        expect(link).to_be_focused()
        page.keyboard.press("Enter")
        expect(page).to_have_url("https://gooddiner.test/scopri.html")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 1280):
            for mode in ("scripts-unavailable", "module-error", "noscript", "module-ok"):
                check(browser, width, mode)
                print("PASS", width, mode)
        browser.close()
