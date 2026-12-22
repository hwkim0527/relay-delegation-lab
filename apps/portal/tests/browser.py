"""Three people, three browsers and a real agent key against local emulators.

Run with: npm run test:browser (needs Python, Playwright, Chrome and Java)
"""
import json, os, re, shutil, subprocess, tempfile, threading, uuid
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
        click(boss, "Applications")
        org, _ = signup("company")
        owner, _ = signup("person")
        ok("the operator script previews, sets one operator and never replaces it")
        ok("three accounts sign up and verify their email under the production security headers")

        mine = Agent(Path(temp, "mine"))
        owner.locator("#agent [name=name]").fill("Desk helper")
        owner.locator("#agent [name=key]").fill(mine.key)
        click(owner, "Register agent")
        code = owner.locator(".agent code").inner_text()
        expect(owner.locator("#agent [name=key]")).to_have_value("")
        mine("link", code)
        ok("the owner registers a key made by the downloadable agent tool")

        owner.evaluate("() => { navigator.clipboard.writeText = () => Promise.reject(new DOMException('', 'NotAllowedError')); }")
        click(owner, "Copy connection code")
        expect(owner.locator("#message")).to_contain_text("blocked copying")
        expect(owner.locator("#message textarea")).to_have_value(code)
        assert owner.evaluate("document.activeElement.selectionEnd") == len(code)
        owner.evaluate("() => { navigator.clipboard.writeText = () => Promise.resolve(); }")
        click(owner, "Copy connection code")
        expect(owner.locator("#message")).to_have_text("Copied.")
        ok("a browser that blocks copying shows the text to copy instead of an error")

        click(org, "Institution")
        org.locator("[name=name]").fill("Exmaple Bank")
        click(org, "Submit application")
        sees(org, "Pending review")
        click(boss, "Decline")
        sees(org, "You can correct it and apply again")
        org.locator("[name=name]").fill("Example Bank & Co.")
        click(org, "Apply again")
        sees(org, "Pending review")
        sees(boss, "Example Bank & Co.")
        click(boss, "Approve after verification")
        expect(org.locator("[name=code]")).to_be_visible()
        ok("a declined institution corrects its application, and every screen updates by itself")

        ask("filing", mine, code)
        sees(owner, "Your registered agent signed this exact request.")
        expect(owner).to_have_title(re.compile(r"^\(1\) "))
        owner.screenshot(path=SHOTS / "request.png", full_page=True)
        owner.set_viewport_size({"width": 375, "height": 760})
        assert owner.locator("article").bounding_box()["y"] < owner.locator("#add").bounding_box()["y"]
        owner.set_viewport_size({"width": 1180, "height": 900})
        click(owner, "Approve")
        sees(owner, "Awaiting disclosure consent")
        sees(org, "hidden until consent")
        expect(org.get_by_role("button", name="Use one check")).to_have_count(0)
        assert "Desk helper" not in org.locator("main").inner_text()
        ok("approval without consent keeps the agent hidden and unusable")

        org.locator("[name=code]").fill("half typed")
        org.locator("[name=code]").focus()
        click(owner, "Allow disclosure")
        sees(org, "The signature matches the agent this member registered.")
        expect(org.locator("[name=code]")).to_have_value("half typed")
        expect(org.locator("[name=code]")).to_be_focused()
        click(org, "Use one check")
        sees(owner, "Used once")
        for page in (org, owner):
            click(page, "View receipt")
            sees(page, "The agent's signature in this receipt was checked again.")
        org.screenshot(path=SHOTS / "institution.png", full_page=True)
        ok("one check is spent, both receipts verify, and a live update keeps typed text")

        # Someone else's key signs a request that names the owner's agent.
        thief = Agent(Path(temp, "thief"))
        thief("link", code)
        ask("booking", thief, code)
        sees(owner, "Your agent did not sign this. Decline it.")
        expect(owner.get_by_role("button", name="Approve", exact=True)).to_have_count(0)
        owner.screenshot(path=SHOTS / "impostor.png", full_page=True)
        click(owner, "Decline")
        sees(org, "Declined or revoked")
        ok("a request signed by another key cannot be approved")

        ask("queue", mine, code)
        expect(owner.get_by_role("button", name="Approve", exact=True)).to_be_visible()
        owner.context.set_offline(True)
        click(owner, "Approve")
        expect(owner.locator("#message")).to_contain_text("Cannot reach the server", timeout=30000)
        owner.context.set_offline(False)
        owner.wait_for_timeout(4000)
        sees(owner, "Awaiting approval")
        expect(owner.get_by_role("button", name="Approve", exact=True)).to_be_enabled()
        ok("approving while offline fails and is not sent later")

        owner.locator("article input[type=checkbox]").check()
        click(owner, "Approve")
        expect(org.get_by_role("button", name="Use one check")).to_be_visible()
        click(owner, "Stop this agent")
        sees(owner, "Stopped agents")
        click(org, "Use one check")
        expect(org.locator("#message")).to_contain_text("could not be completed")
        assert org.get_by_role("button", name="View receipt").count() == 1
        ok("approval and consent in one step, then stopping the agent blocks the open check")

        for page, name in ((owner, "owner-ko"), (org, "institution-ko")):
            click(page, "한국어")
            page.set_viewport_size({"width": 360, "height": 820})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name
            page.screenshot(path=SHOTS / f"{name}.png", full_page=True)
        sees(owner, "정지한 AI")
        ok("Korean on a 360 px screen without sideways scrolling")

        click(owner, "로그아웃")
        sees(owner, "내 AI인지")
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
