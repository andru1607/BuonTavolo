"""Offline Chromium checks for the DinerPass PNG share and download paths."""
from base64 import b64encode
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
    document.addEventListener('click', event => {
        const link = event.target.closest('a[download]');
        if (!link) return;
        if (!link.isConnected || !link.href.startsWith('data:image/png;base64,'))
            throw new Error('Invalid download');
        downloads.push(link.download);
    });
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
            if outcome[1]:
                with page.expect_download(timeout=5000) as pending:
                    actual = page.evaluate(run_case, [story, mode])
                download = pending.value
                assert download.suggested_filename == png[0]
                data = download.path().read_bytes()
                assert data.startswith(b"\x89PNG\r\n\x1a\n")
                dimensions = page.evaluate("""async encoded => {
                    const image = new Image();
                    image.src = 'data:image/png;base64,' + encoded;
                    await image.decode();
                    return [image.naturalWidth, image.naturalHeight];
                }""", b64encode(data).decode("ascii"))
                assert dimensions == [1080, 1920], (mode, dimensions)
            else:
                actual = page.evaluate(run_case, [story, mode])
            assert actual == outcome, (mode, actual)
            print("PASS", mode)
            page.close()
        browser.close()
