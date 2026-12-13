"""Check the presentation request panel with and without JavaScript, entirely offline."""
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


def check(browser, width, scripts):
    page = browser.new_page(viewport={"width": width, "height": 750},
                            java_script_enabled=scripts, service_workers="block")
    page.route("**/*", serve)
    page.goto("https://gooddiner.test/business.html")
    page.locator('a[href="#richiesta"]').first.press("Enter")
    panel = page.locator("#lead-disabled")
    request = panel.get_by_role("link", name="Invia una richiesta")
    demo = panel.get_by_role("link", name="Apri la demo")
    faq = panel.get_by_role("link", name="Consulta le domande frequenti")
    expect(panel.locator('a[href^="mailto:"]')).to_be_visible()
    if scripts:
        expect(request).to_have_attribute("href", "/?gd_business_contact=1")
        expect(demo).to_be_visible()
        expect(faq).to_have_count(0)
    else:
        expect(request).to_have_count(0)
        expect(demo).to_have_count(0)
        expect(panel.locator(".business-nojs-help p")).to_be_visible()
        assert "attiva JavaScript" in panel.locator(".business-nojs-help p").inner_text()
        faq.press("Enter")
        expect(page.get_by_role("heading", name="Domande frequenti")).to_be_focused()
        question = page.get_by_text("È già disponibile per tutti i ristoranti?", exact=True)
        question.press("Enter")
        expect(question.locator("xpath=..")).to_have_attribute("open", "")
        expect(question.locator("+ p")).to_contain_text("codice invito monouso")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 390, 1280):
            for scripts in (False, True):
                check(browser, width, scripts)
                print("PASS", width, scripts)
        browser.close()
