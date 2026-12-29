"""Run via GPM_QUICK_BROWSER_TEST=1 node --test tests/server-v2-integration.test.js.
Uses that test's temporary server, owner session and PostgreSQL, never a deployed site.
"""
import asyncio
import os
import re
from urllib.parse import urlsplit, parse_qs

from playwright.async_api import async_playwright, expect


async def run():
    base = os.environ["GPM_TEST_ORIGIN"]
    assert re.fullmatch(r"http://127\.0\.0\.1:\d+", base)
    name, value = os.environ["GPM_TEST_COOKIE"].split("=", 1)
    errors = []
    loading = asyncio.Event()
    release = asyncio.Event()
    delay = False

    async def network(route):
        url = route.request.url
        if not url.startswith((base + "/", "blob:" + base + "/", "data:")):
            return await route.abort()
        if delay and route.request.method == "GET" and "/api/drafts/quick?id=" in url:
            loading.set()
            await release.wait()
        await route.continue_()

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            executable_path=os.environ.get("GPM_TEST_CHROMIUM"), headless=True
        )

        async def page(width):
            ctx = await browser.new_context(
                viewport={"width": width, "height": 844},
                is_mobile=width < 500, has_touch=width < 500, reduced_motion="reduce"
            )
            await ctx.add_cookies([{"name": name, "value": value, "url": base.replace("http:", "https:") + "/", "secure": True, "httpOnly": True, "sameSite": "Lax"}])
            await ctx.route("**/*", network)
            tab = await ctx.new_page()
            tab.set_default_timeout(10000)
            tab.on("pageerror", lambda e: errors.append(str(e)))
            return tab

        def button(tab, label):
            return tab.get_by_role("button", name=label, exact=True)

        async def saved(tab):
            await expect(tab.locator(".qw-sync")).to_have_text("已同步至 GPM")

        try:
            phone = await page(320)
            await phone.goto(base + "/m")
            await button(phone, "打开菜单").click()
            await phone.get_by_role("button", name=re.compile("随手备稿")).click()
            await expect(phone.locator("#qw-body")).to_be_visible()
            previous = await phone.get_by_label("切换选题").input_value()
            await button(phone, "新建草稿").click()
            await phone.locator("#qw-idea").fill("在路上记下的第二个选题")

            # Hold the first read after creation. The old editor must not receive
            # keystrokes while the phone is waiting for its new document.
            delay = True
            await button(phone, "保存草稿").click()
            await asyncio.wait_for(loading.wait(), 10)
            await expect(phone.locator("#qw-title")).to_have_count(0)
            await expect(phone.locator("#qw-idea")).to_have_attribute("readonly", "")
            delay = False
            release.set()

            await phone.locator("#qw-title").fill("第一笔输入属于新稿")
            await phone.locator("#qw-body").fill("手机端新稿正文")
            await saved(phone)
            current = parse_qs(urlsplit(phone.url).query)["id"][0]
            assert current != previous
            assert await phone.evaluate("document.documentElement.scrollWidth === innerWidth")

            async def draft(key):
                result = await phone.request.get(base + "/api/drafts/quick?id=" + key,
                                                 headers={"x-repo-board": "1"})
                assert result.ok
                return (await result.json())["draft"]

            assert "xiaohongshu:0" not in (await draft(previous))["edits"]
            await button(phone, "抖音").click()
            await phone.locator("#qw-body").fill("切换平台时也要保存")
            await button(phone, "B 站").click()
            await expect(phone.locator("#qw-body")).to_have_value("在路上记下的第二个选题")
            for _ in range(50):
                if (await draft(current))["lastSlot"] == "douyin:0":
                    break
                await asyncio.sleep(0.1)
            computer = await page(1280)
            await computer.goto(base + "/drafts?line=quick")
            await expect(computer.locator("#qw-body")).to_have_value("切换平台时也要保存")
            await button(computer, "小红书").click()
            await expect(computer.locator("#qw-title")).to_have_value("第一笔输入属于新稿")

            await button(phone, "小红书").click()
            await phone.context.set_offline(True)
            await phone.locator("#qw-body").fill("手机离线修改")
            await expect(phone.locator(".qw-sync")).to_have_text("未同步")
            await computer.locator("#qw-body").fill("电脑在线修改")
            await saved(computer)
            await phone.context.set_offline(False)
            await expect(phone.locator(".qw-warning pre")).to_contain_text("电脑在线修改")
            await expect(phone.locator("#qw-body")).to_have_value("手机离线修改")
            cloud = await draft(current)
            assert cloud["edits"]["xiaohongshu:0"]["body"] == "电脑在线修改"
            assert not cloud["posts"]
            assert not errors, errors
        finally:
            release.set()
            await browser.close()


asyncio.run(run())
