"""Check the install dialog's accessible instructions and keyboard focus offline."""
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def serve(route):
    url = urlsplit(route.request.url)
    if url.hostname == "gooddiner.test" and url.path in ("/scopri.html", "/install.js", "/install.css"):
        route.fulfill(path=ROOT / url.path[1:])
    else:
        route.abort()


def check(browser, device, hint):
    page = browser.new_page(**device, service_workers="block")
    page.route("**/*", serve)
    page.goto("https://gooddiner.test/scopri.html")
    trigger = page.locator("[data-gd-install]")
    for key in ("Escape", "Enter"):
        trigger.press("Enter")
        dialog = page.get_by_role("dialog", name="Installa GoodDiner")
        message = dialog.locator("p").inner_text()
        assert hint in message, message
        expect(dialog).to_have_accessible_description(message, timeout=1000)
        close = dialog.get_by_role("button", name="Ho capito")
        expect(close).to_be_focused()
        page.keyboard.press(key)
        expect(dialog).to_have_count(0)
        expect(trigger).to_be_focused()
    trigger.press("Enter")
    # Reopen while the browser still has the previous close event queued.
    page.evaluate("""() => new Promise(resolve => {
        const previous = document.querySelector('#gd-install-dialog');
        previous.addEventListener('close', resolve, {once:true});
        previous.close();
        document.querySelector('[data-gd-install]').click();
    })""")
    expect(dialog).to_be_visible(timeout=1200)
    expect(dialog.get_by_role("button", name="Ho capito")).to_be_focused()
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for model, hint in (("iPhone 13", "Safari"), ("Pixel 7", "tre puntini"),
                            ("Desktop Chrome", "Chrome o Edge")):
            check(browser, pw.devices[model], hint)
            print("PASS", model, "Escape / Enter")
        browser.close()
