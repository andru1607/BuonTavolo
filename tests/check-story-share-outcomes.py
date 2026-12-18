"""Offline Chromium checks for the DinerPass PNG share and download paths."""
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

source = (Path(__file__).resolve().parents[1] / "official.js").read_text()
story = source[source.index("  function dinerpassStoryCanvas("):
               source.index("  function dinerpassCollectionView(")]

run_case = """async ([source, mode]) => {
    const fileNames = [], downloads = [], messages = [];
    const card = {code:'explorer', name:'Edizione di prova', unlocked:mode !== 'locked'};
    const state = {side:'customer', user:{id:'fixture'}, dinerpassCollection:{cards:[card]}};
    const shareAPI = {
        canShare: () => {
            if (mode === 'probe-error') throw new Error('Sharing capability unavailable');
            return mode !== 'unsupported';
        },
        share: async ({files}) => {
            const file = files[0];
            const bitmap = await createImageBitmap(file);
            if (file.type !== 'image/png' || bitmap.width !== 1080 || bitmap.height !== 1920)
                throw new Error('Invalid image');
            bitmap.close();
            fileNames.push(file.name);
            if (mode === 'cancel') throw new DOMException('Cancelled', 'AbortError');
            if (mode === 'switch') state.user = {id:'different-fixture'};
            if (mode === 'switch' || mode === 'declined') throw new Error('File sharing unavailable');
        }
    };
    HTMLAnchorElement.prototype.click = function () {
        if (!this.isConnected || !this.href.startsWith('data:image/png;base64,'))
            throw new Error('Invalid download');
        downloads.push(this.download);
    };
    const exportStory = new Function('state','navigator','toast','passTheme','accountLoadGeneration',
        source + 'return exportDinerpassStory;')(state,shareAPI,m => messages.push(m),()=>'explorer',1);
    await exportStory('explorer');
    return [fileNames, downloads, messages.length, document.querySelectorAll('a[download]').length];
}"""

if __name__ == "__main__":
    png = ["gooddiner-dinerpass-explorer.png"]
    expected = {
        "success": [png, [], 0, 0],
        "cancel": [png, [], 0, 0],
        "unsupported": [[], png, 1, 0],
        "probe-error": [[], png, 1, 0],
        "declined": [png, png, 1, 0],
        "switch": [png, [], 0, 0],
        "locked": [[], [], 0, 0],
    }
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for mode, outcome in expected.items():
            page = browser.new_page(service_workers="block")
            page.route("**/*", lambda route: route.abort())
            actual = page.evaluate(run_case, [story, mode])
            assert actual == outcome, (mode, actual)
            print("PASS", mode)
            page.close()
        browser.close()
