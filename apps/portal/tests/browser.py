"""Three people, three browsers and a real agent key against local emulators.

Run with: npm run test:browser (needs Python, Playwright, Chrome and Java)
"""
import json, os, re, shutil, subprocess, tempfile, threading, time, uuid
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.request import Request, urlopen
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "local" / "shots"
SHOTS.mkdir(parents=True, exist_ok=True)
settings = json.loads((ROOT / "firebase.json").read_text(encoding="utf-8"))
ports = settings["emulators"]
AUTH = f"http://127.0.0.1:{ports['auth']['port']}"
STORE = f"127.0.0.1:{ports['firestore']['port']}"
PROJECT = "demo-yesmyagent"
CHECK = "Check the approval (once)"
NODE = shutil.which("node")
# Serve the production headers, plus the two emulator addresses.
HEADERS = {h["key"]: h["value"] for h in settings["hosting"]["headers"][0]["headers"]}
HEADERS["Content-Security-Policy"] = HEADERS["Content-Security-Policy"].replace(
    "connect-src 'self'", f"connect-src 'self' {AUTH} http://{STORE}")


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html"}

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT / "local"), **k)

    def end_headers(self):
        for k, v in HEADERS.items():
            self.send_header(k, v)
        super().end_headers()

    def log_message(self, *a):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
SITE = f"http://127.0.0.1:{server.server_port}"


def api(url, data=None, method="GET"):
    head = {"Content-Type": "application/json"}
    body = json.dumps(data).encode() if data else None
    return json.load(urlopen(Request(url, data=body, method=method, headers=head), timeout=6))


class Agent:
    """The downloadable agent tool with its own private key folder."""

    def __init__(self, folder):
        self.home = str(folder)
        self.key = self("new")

    def __call__(self, *args):
        done = subprocess.run([NODE, str(ROOT / "local" / "agent.mjs"), *args], capture_output=True, text=True,
                              encoding="utf-8", timeout=20, env={**os.environ, "YESMYAGENT_HOME": self.home})
        assert done.returncode == 0, done.stderr
        return done.stdout.strip()


def click(page, name):
    page.get_by_role("button", name=name, exact=True).click()


def sees(page, text):
    expect(page.locator("main")).to_contain_text(text)


def todo(page, text, act):
    """The line that says what to do now, and whether this person has to act."""
    expect(page.locator(".todo")).to_contain_text(text)
    expect(page.locator(".todo.act")).to_have_count(1 if act else 0)


def left(page, selector):
    return page.locator(selector).first.bounding_box()["x"]


def shoot(page, name):
    """The same moment in Korean, for a person to look at."""
    click(page, "한국어")
    page.screenshot(path=SHOTS / f"{name}.png", full_page=True)
    click(page, "English")


def ok(text):
    print("PASS ·", text, flush=True)


with sync_playwright() as p, tempfile.TemporaryDirectory() as temp:
    browser = p.chromium.launch(channel="chrome", headless=True)
    pages, errors = {}, []

    def signup(role):
        email = role + uuid.uuid4().hex[:8] + "@example.invalid"
        page = browser.new_page(viewport={"width": 1180, "height": 900}, locale="en-US")
        page.set_default_timeout(8000)
        page.on("pageerror", lambda e: errors.append(f"{role}: {e}"))
        # While offline, the Firestore library probes a Google image to see whether the network is down.
        # The policy blocks it and nothing depends on it. Any other blocked request is a defect.
        page.on("console", lambda m: errors.append(f"{role}: {m.text}")
                if "Content Security Policy" in m.text and "google.com/images/cleardot.gif" not in m.text else None)
        page.on("dialog", lambda d: d.accept())
        page.goto(SITE + "/?lang=en")
        if role == "operator":
            link = page.locator('footer a[href="./licenses.txt"]')
            expect(link).to_have_text("Software licenses and third-party notices ↗")
            response = page.request.get(SITE + "/licenses.txt")
            assert response.ok
            for phrase in ["Apache License", "firebase@", "BSD-3-Clause", "Oleksii Vasyliev",
                           "Jake Archibald", "Microsoft Corporation"]:
                assert phrase in response.text(), phrase
            agent = page.request.get(SITE + "/agent.mjs")
            assert agent.ok and "END OF TERMS AND CONDITIONS" in agent.text()
            click(page, "한국어")
            expect(link).to_have_text("소프트웨어 라이선스 및 외부 고지 ↗")
            click(page, "English")
            ok("license link in both languages, third-party notices and standalone agent license")
        pages[role] = page
        click(page, "Create account")
        page.locator("input[name=email]").fill(email)
        page.locator("input[name=password]").fill("Test!" + uuid.uuid4().hex)
        page.get_by_role("checkbox").check()
        click(page, "Register and send verification")
        sees(page, "Verify your email")
        sees(page, "It may be in your spam folder.")
        click(page, "I verified my email")
        expect(page.locator("#message")).to_contain_text("has not been opened yet")
        codes = api(f"{AUTH}/emulator/v1/projects/{PROJECT}/oobCodes")["oobCodes"]
        code = next(c["oobCode"] for c in codes if c["email"] == email)
        api(f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-key", {"oobCode": code}, "POST")
        click(page, "I verified my email")
        sees(page, "My agents")
        page.locator("#member summary").click()
        return page, page.locator("#member code").inner_text()

    def ask(task, signer, code):
        """Institution enters the code, the agent signs, the institution sends."""
        org.locator("[name=code]").fill(code)
        org.locator("[name=action]").select_option(task)
        click(org, "Create challenge")
        org.locator("[name=proof]").fill(signer("sign", org.locator(".challenge").inner_text()))
        click(org, "Send request")
        expect(org.locator("#message")).to_contain_text("Sent.")

    try:
        boss, boss_id = signup("operator")
        tool = [NODE, str(ROOT / "scripts" / "operator.mjs"), boss_id]
        preview = subprocess.run(tool, capture_output=True, text=True, encoding="utf-8", timeout=20)
        assert preview.returncode == 0 and "Nothing was changed" in preview.stdout, preview.stderr
        assert subprocess.run([*tool, "--yes"], capture_output=True, timeout=20).returncode == 0
        again = subprocess.run([*tool, "--yes"], capture_output=True, text=True, encoding="utf-8", timeout=20)
        assert again.returncode == 1 and "already" in again.stderr, again.stderr
        boss.reload()
        sees(boss, "Operator account")
        with boss.expect_popup() as separate:
            boss.get_by_role("link", name="Sign in as staff in a new tab ↗").click()
        other = separate.value
        expect(other.locator('input[name=email]')).to_be_visible()
        sees(other, "Sign-in is specific to this tab.")
        expect(other.locator("article")).to_have_count(0)
        other.close()
        click(boss, "한국어")
        sees(boss, "운영자 계정")
        expect(boss.get_by_role("link", name="새 탭에서 기관 로그인 ↗")).to_have_attribute("href", "./?lang=ko")
        click(boss, "English")
        click(boss, "Applications")
        ok("the operator opens a separate sign-in tab without copying or ending the current session")
        org, _ = signup("company")
        owner, _ = signup("person")
        ok("the operator script previews, sets one operator and never replaces it")
        ok("three accounts sign up and verify their email under the production security headers")

        todo(owner, "Register your agent.", True)
        sees(owner, "If you work for an institution, choose “Institution” above.")
        todo(boss, "No institution is waiting", False)
        mine = Agent(Path(temp, "mine"))
        owner.locator("#agent [name=name]").fill("Desk helper")
        owner.locator("#agent [name=key]").fill(mine.key)
        click(owner, "Register agent")
        code = owner.locator(".agent code").inner_text()
        expect(owner.locator("#agent [name=key]")).to_have_value("")
        mine("link", code)
        todo(owner, "New requests appear here on their own.", False)
        ok("the owner registers a key made by the downloadable agent tool")

        owner.evaluate("() => { navigator.clipboard.writeText = () => Promise.reject(new DOMException('', 'NotAllowedError')); }")
        click(owner, "Copy connection code")
        expect(owner.locator("#message")).to_contain_text("blocked copying")
        expect(owner.locator("#message textarea")).to_have_value(code)
        assert owner.evaluate("document.activeElement.selectionEnd") == len(code)
        owner.evaluate("() => { navigator.clipboard.writeText = () => Promise.resolve(); }")
        click(owner, "Copy connection code")
        expect(owner.locator("#message")).to_have_text("Copied.")
        expect(owner.locator("#message")).to_be_empty(timeout=9000)
        ok("a browser that blocks copying shows the text to copy instead of an error")

        click(org, "Institution")
        todo(org, "Enter your institution's name and apply.", True)
        org.locator("[name=name]").fill("Exmaple Bank")
        click(org, "Submit application")
        sees(org, "Pending review")
        todo(org, "The operator is reviewing", False)
        todo(boss, "Institutions waiting for review: 1.", True)
        click(boss, "Decline")
        sees(org, "You can correct it and apply again")
        org.locator("[name=name]").fill("Example Bank & Co.")
        click(org, "Apply again")
        sees(org, "Pending review")
        sees(boss, "Example Bank & Co.")
        click(boss, "Approve after verification")
        expect(org.locator("[name=code]")).to_be_visible()
        sees(org, "Institution staff")
        expect(org.get_by_text("Operator account", exact=True)).to_have_count(0)
        todo(org, "When a member's agent contacts you", False)
        ok("a declined institution corrects its application, and every screen updates by itself")

        ask("filing", mine, code)
        sees(owner, "Your registered agent signed this exact request.")
        expect(owner).to_have_title(re.compile(r"^\(1\) "))
        todo(owner, "Requests that need your answer: 1.", True)
        click(owner, "Go to request")
        expect(owner.locator("article[data-next]")).to_be_focused()
        sees(owner, "Response deadline")
        expect(owner.locator("article time")).to_contain_text("left")
        sees(owner, "Example Bank & Co. is waiting for your answer. Approve if you gave Desk helper this task.")
        todo(org, "Waiting for the member's answer.", False)
        sees(org, "There is nothing to press now.")
        sees(org, "Waiting for the member")
        expect(org.locator("main button.primary")).to_have_count(0)
        assert left(owner, "article") < left(owner, "#add")
        shoot(org, "1-institution-waits")
        shoot(owner, "2-owner-is-asked")
        owner.set_viewport_size({"width": 375, "height": 760})
        assert owner.locator("article").bounding_box()["y"] < owner.locator("#add").bounding_box()["y"]
        owner.set_viewport_size({"width": 1180, "height": 900})
        click(owner, "Approve")
        sees(owner, "the institution cannot check it yet. Allow disclosure to finish.")
        sees(owner, "Consent deadline")
        sees(org, "Consent deadline")
        expect(org.locator("article time")).to_have_attribute(
            "datetime", owner.locator("article time").get_attribute("datetime"))
        todo(owner, "Requests that need your answer: 1.", True)
        sees(org, "hidden until consent")
        sees(org, "has not agreed to share it. Nothing to press now.")
        expect(org.get_by_role("button", name=CHECK)).to_have_count(0)
        assert "Desk helper" not in org.locator("main").inner_text()
        ok("approval without consent keeps the agent hidden and unusable")

        org.locator("[name=code]").fill("half typed")
        org.locator("[name=code]").focus()
        click(owner, "Allow disclosure")
        sees(org, "The signature matches the agent this member registered.")
        sees(org, "Check deadline")
        expect(org.locator("article time")).to_have_attribute(
            "datetime", owner.locator("article time").get_attribute("datetime"))
        expect(org.locator("[name=code]")).to_have_value("half typed")
        expect(org.locator("[name=code]")).to_be_focused()
        assert left(org, "article") > left(org, "[name=code]"), "the form moved while someone was typing"
        todo(org, "Approved and ready to check: 1.", True)
        todo(owner, "New requests appear here on their own.", False)
        sees(owner, "It is Example Bank & Co.'s turn to check.")
        assert left(owner, "article") < left(owner, "#add"), "the card moved after the owner's last press"
        org.locator("[name=code]").fill("")
        shoot(org, "3-institution-can-check")
        click(org, CHECK)
        sees(owner, "Example Bank & Co. checked your approval. It cannot be used again.")
        sees(org, "You checked the member's approval. It cannot be used again.")
        todo(org, "When a member's agent contacts you", False)
        assert left(org, "article") < left(org, "[name=code]"), "the card moved after the institution's check"
        for page in (org, owner):
            click(page, "View receipt")
            sees(page, "The agent's signature in this receipt was checked again.")
        shoot(org, "4-institution-done")
        org.reload()
        sees(org, "Institution staff")
        expect(org.get_by_role("button", name="Institution", exact=True)).to_have_attribute("aria-current", "page")
        sees(org, "You checked the member's approval.")
        ok("one check is spent, both receipts verify, and a live update keeps typed text")

        # Someone else's key signs a request that names the owner's agent.
        thief = Agent(Path(temp, "thief"))
        thief("link", code)
        ask("booking", thief, code)
        sees(owner, "This request did not come from your agent. Decline it.")
        todo(owner, "Requests that need your answer: 1.", True)
        expect(owner.get_by_role("button", name="Approve", exact=True)).to_have_count(0)
        shoot(owner, "5-owner-sees-impostor")
        click(owner, "Decline")
        sees(org, "The member declined or took back the approval.")
        ok("a request signed by another key cannot be approved")

        ask("queue", mine, code)
        expect(owner.get_by_role("button", name="Approve", exact=True)).to_be_visible()
        owner.context.set_offline(True)
        click(owner, "Approve")
        expect(owner.locator("#message")).to_contain_text("Cannot reach the server", timeout=30000)
        owner.context.set_offline(False)
        expect(owner.locator("main")).not_to_contain_text("Connection lost.", timeout=15000)
        sees(owner, "Your answer needed")
        expect(owner.get_by_role("button", name="Approve", exact=True)).to_be_enabled()
        ok("approving while offline fails and is not sent later")

        owner.locator("article input[type=checkbox]").check()
        click(owner, "Approve")
        expect(org.get_by_role("button", name=CHECK)).to_be_visible()
        ask("filing", mine, code)
        sees(owner, "Your answer needed")
        sees(org, "Waiting for the member")
        click(org, "Go to request")
        expect(org.locator("article[data-next]")).to_be_focused()
        click(owner, "Stop this agent")
        sees(owner, "Stopped agents")
        todo(owner, "Register your agent.", True)
        expect(org.get_by_role("button", name=CHECK)).to_have_count(0)
        expect(org.locator("article").nth(0)).to_contain_text("Declined or revoked")
        expect(org.locator("article").nth(1)).to_contain_text("Declined or revoked")
        expect(org.locator("article time")).to_have_count(0)
        todo(org, "When a member's agent contacts you", False)
        expect(org.get_by_role("button", name="View receipt")).to_have_count(1)
        click(org, "View receipt")
        sees(org, "The agent's signature in this receipt was checked again.")
        ok("stopping an agent removes the pending check at the desk and keeps completed receipts")

        # Exercise suspension and expiry independently of stopping the first agent.
        replacement = Agent(Path(temp, "replacement"))
        owner.locator("#agent [name=name]").fill("New helper")
        owner.locator("#agent [name=key]").fill(replacement.key)
        click(owner, "Register agent")
        sees(owner, "New helper")
        new_code = owner.locator(".agent code").inner_text()
        replacement("link", new_code)
        ask("queue", replacement, new_code)
        owner.locator("article input[type=checkbox]").check()
        click(owner, "Approve")
        expect(org.get_by_role("button", name=CHECK)).to_be_visible()

        for page, name in ((owner, "owner-ko"), (org, "institution-ko")):
            click(page, "한국어")
            page.set_viewport_size({"width": 360, "height": 820})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name
            page.screenshot(path=SHOTS / f"{name}.png", full_page=True)
        sees(owner, "정지한 AI")
        expect(owner.locator("footer a[href*='github.io']")).to_have_count(0)
        ok("Korean on a 360 px screen without sideways scrolling")

        click(boss, "Suspend")
        todo(org, "기관 승인이 정지되었습니다.", True)
        sees(org, "기관 승인이 정지되어 확인할 수 없습니다.")
        expect(org.get_by_role("button", name="고객의 승인 확인하기")).to_have_count(0)
        org.screenshot(path=SHOTS / "institution-suspended.png", full_page=True)
        for page, line in (
            (org, "Time ran out. Send a new request if it is still needed."),
            (owner, "Time ran out. If it is still needed, the institution has to ask again."),
        ):
            page.clock.set_fixed_time(time.time() + 6 * 60)
            page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
            sees(page, "시간이 지나 쓸 수 없습니다." if page == org else "시간이 지나 끝났습니다.")
            expect(page.locator("article time")).to_have_count(0)
            click(page, "English")
            sees(page, line)
            click(page, "한국어")
        org.screenshot(path=SHOTS / "institution-expired.png", full_page=True)
        ok("a suspended institution and a request out of time say so, with nothing to press")

        click(owner, "로그아웃")
        sees(owner, "내 AI인지")
        expect(owner.locator("footer a[href*='github.io']")).to_be_visible()
        assert "Desk helper" not in owner.content()
        owner.locator("footer summary").click()
        # Readable as text, because a mail link does nothing without a mail app.
        expect(owner.locator("footer").get_by_text("help@example.invalid", exact=True)).to_be_visible()
        ok("the contact address is readable on the page")
        assert not errors, errors
        ok("signing out clears the page, no script or policy errors")
    except Exception:
        for role, page in pages.items():
            page.screenshot(path=SHOTS / f"failed-{role}.png", full_page=True)
            print(role, "|", page.locator("#message").inner_text(), "|", page.locator("main").inner_text()[-300:].replace("\n", " / "))
        print(errors)
        raise
    finally:
        browser.close()
