"""Optional Playwright smoke test against the local GPM build."""
from playwright.sync_api import sync_playwright, expect


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 840})
    calls = []

    def stub(route):
        action = route.request.post_data_json["action"]
        calls.append(action)
        route.fulfill(json={"local": False, "recorded": 0, "recent": []})

    page.route("**/api/video", stub)
    page.goto("http://127.0.0.1:8935/video#extract")
    field = page.get_by_label("视频链接", exact=True)
    field.fill("未提交的视频")
    expect(page.locator(".vp-inbox")).to_have_count(0)
    assert "inboxStatus" not in calls
    page.locator('nav a[href="#inbox"]').click()
    expect(page.locator("nav a.active")).to_have_text("飞书灵感箱")
    expect(field).to_have_count(0)
    expect(page.locator(".vp-inbox")).to_contain_text("已记录")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.go_back()
    expect(field).to_have_value("未提交的视频")
    page.evaluate("location.hash='check-inbox'")
    expect(page).to_have_url("http://127.0.0.1:8935/video#inbox")
    expect(page.locator(".vp-inbox")).to_contain_text("已记录")
    assert calls.count("inboxCheck") == 1
    page.close()
    print(width, "OK")


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        for width in (1280, 390, 320):
            check(browser, width)
        browser.close()
