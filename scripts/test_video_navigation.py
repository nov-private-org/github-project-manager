"""Optional Playwright smoke test against the local GPM build."""
from playwright.sync_api import sync_playwright, expect


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 840})
    calls = []

    def stub(route):
        action = route.request.post_data_json["action"]
        calls.append(action)
        if action=='history':
            calls.append(route.request.post_data_json.get("origin"))
            route.fulfill(json=dict(rows=[],days=[],total=0,archiveTotal=0))
            return
        route.fulfill(json={"local": False, "recorded": 1, "recent": [
            dict(at=1000,kind="图片",stage="已记录",thumbs=["/9j/"],urls=["https://b23.tv/example"])]})

    page.route("**/api/video", stub)
    page.goto("http://127.0.0.1:8935/video#extract")
    field = page.get_by_label("视频链接", exact=True)
    field.fill("未提交的视频")
    expect(page.locator(".fi")).to_have_count(0)
    assert "inboxStatus" not in calls
    page.locator('nav a[href="#inbox"]').click()
    expect(page.locator("nav a.active")).to_have_text("飞书灵感箱")
    expect(field).to_have_count(0)
    expect(page.locator(".fi")).to_contain_text("已记录")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.go_back()
    expect(field).to_have_value("未提交的视频")
    page.evaluate("location.hash='check-inbox'")
    expect(page).to_have_url("http://127.0.0.1:8935/video#inbox")
    expect(page.locator(".fi")).to_contain_text("已记录")
    assert calls.count("inboxCheck") == 1
    expect(page.locator(".fi-photos img")).to_have_count(1)
    expect(page.locator(".fi-url")).to_have_attribute("href","https://b23.tv/example")
    page.locator(".fi-tabs a").click()
    expect(page.locator(".vd-context")).to_contain_text("飞书灵感箱")
    if width<800:
        page.locator(".vd-mobile").click()
    expect(page.locator(".vd-source:visible input:checked").first).to_be_visible()
    page.wait_for_timeout(250)
    assert "feishu" in calls
    page.close()
    print(width, "OK")


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        for width in (1280, 390, 320):
            check(browser, width)
        browser.close()
