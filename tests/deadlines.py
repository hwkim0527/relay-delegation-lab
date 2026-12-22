"""Check the static demo with Playwright's controlled browser clock."""
import os
from playwright.sync_api import expect, sync_playwright

url = os.environ["RELAY_URL"]
with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.environ.get("BROWSER_CHANNEL", "chrome"))
    page = browser.new_page(locale="en-US")
    page.set_default_timeout(5000)
    page.clock.install(time="2026-01-15T00:00:00Z")
    page.clock.pause_at("2026-01-15T00:01:00Z")
    page.goto(url, wait_until="networkidle")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def click(key):
        page.locator(f'button[data-do="{key}"]:visible').last.click()

    def waiting():
        click("new:show")
        click("approve")
        click("use")

    dialog = page.get_by_role("dialog")
    main = page.get_by_role("main")
    waiting()
    deadline = "Consent deadline 15 Jan, 09:06:00 KST"
    expect(dialog).to_contain_text(deadline)
    click("close")
    expect(main).to_contain_text(deadline)
    page.locator('button[data-do^="open:"]').click()
    page.clock.fast_forward(299999)
    expect(dialog).to_contain_text("Confirm sharing")
    page.clock.fast_forward(1)
    expect(dialog).to_contain_text("Request expired")
    expect(dialog.get_by_role("checkbox")).to_have_count(0)
    click("close")
    expect(main).to_contain_text("Nothing active yet")

    waiting()
    click("close")
    page.clock.fast_forward(300000)
    expect(main).to_contain_text("Nothing active yet")

    click("new:qr")
    click("approve")
    expect(page.locator("#qr-img")).to_be_visible()
    page.clock.fast_forward(60000)
    click("present")
    expect(dialog).to_contain_text("Consent deadline 15 Jan, 09:13:00 KST")
    page.clock.fast_forward(60000)
    expect(dialog).to_contain_text("Request expired")
    click("close")

    click("language")
    waiting()
    expect(dialog).to_contain_text("동의 마감")
    # Simulate a backgrounded tab resuming with a later wall clock.
    page.clock.set_system_time("2026-01-15T00:20:00Z")
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    expect(dialog).to_contain_text("새 요청을 시작하세요")
    click("close")
    click("activity")
    expect(main).to_contain_text("아직 영수증이 없습니다")
    assert not errors, errors
    browser.close()
    print("PASS · consent deadlines, active list, QR expiry, tab return, no receipts")
