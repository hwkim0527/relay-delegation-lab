const $ = (sel) => document.querySelector(sel);
const dialog = $("dialog");
const demo = window.relayDemo;
function preference(key, value) {
  const name = demo ? "relay-lab." + key : key;
  try {
    if (value === undefined) return localStorage.getItem(name);
    localStorage.setItem(name, value);
  } catch {
    // Storage is optional, including when embedded browser settings block it.
  }
}
const requested = new URLSearchParams(location.search).get("lang");
// An explicit link wins, then the saved choice, then the browser language.
let ko = /^ko\b/i.test(requested || preference("lang") || navigator.language);
let big = preference("big") === "yes";
let state,
  templates,
  image,
  view = "home",
  activeId = "",
  busy = false,
  timer,
  expiryTimer,
  opener,
  lastSpeech;
const t = (en, kr) => (ko ? kr : en);
const paths = {
  bank: "M2 9 12 3l10 6H2Zm2 11h16M6 12v5m6-5v5m6-5v5",
  phone:
    "M7 3H4a2 2 0 0 0-2 2c1 9 8 16 17 17a2 2 0 0 0 2-2v-3l-5-2-2 2c-3-1-5-3-6-6l2-2-3-5Z",
  qr: "M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zm6 0v3m-6 3h6",
  show: "M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 6v2m0 3v2m0 3v2",
  check: "m5 12 4 4L19 6",
  close: "M6 6l12 12M6 18 18 6",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  launch: "M5 19 19 5M6 5h13v13",
  right: "m9 5 7 7-7 7",
  pause: "M8 5v14m8-14v14",
  shield: "M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6",
  sound: "M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q7 7 0 14",
  globe:
    "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20Z",
  clock: "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM12 6v6l4 2",
  agent:
    "M5 6h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V8q0-2 2-2ZM12 2v4M8 11v3m8-3v3M1 11v4m22-4v4",
};
const icon = (k) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
const button = (id, label, cls = "btn") =>
  `<button class="${cls}" data-do="${id}">${label}</button>`;
const tool = (id, label, body) =>
  `<button class="tool ${id === "big" && big ? "pressed" : ""}" data-do="${id}" title="${label}" aria-label="${label}" ${id === "big" ? `aria-pressed="${big}"` : ""}>${body}</button>`;
const tile = (k) => `<div class="tile ${k}">${icon(k)}</div>`;
const badge = (txt) => `<span class="chip"><i class="dot"></i>${txt}</span>`;
const fmt = (n) =>
  new Date(n).toLocaleString(ko ? "ko-KR" : "en-GB", {
    timeZone: "Asia/Seoul",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
const details = (rows) =>
  `<dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
const banner = (txt, warn = false) =>
  `<div class="banner ${warn ? "warn" : ""}">${icon(warn ? "clock" : "shield")}<span>${txt}</span></div>`;
const actions = (items) => `<div class="actions">${items}</div>`;
const primary = (id, label) => button(id, label, "btn primary");
const agentName = (k) =>
  ({
    "assistant-a": t("Assistant A", "AI 비서 A"),
    "assistant-b": t("Assistant B", "AI 비서 B"),
    hanbit: t("Hanbit AI", "한빛 업무 AI"),
    unknown: t("AI not verified", "AI 미확인"),
  })[k];
const task = (k) =>
  ({
    show: [
      t("Check my showtime", "공연 시간 확인"),
      t("Harbor Theater", "하버 공연장"),
      t("Read the start time for R-204", "예약 R-204의 시작 시각만 조회"),
      t("The show starts at 7:30 PM.", "오늘 저녁 7시 30분에 시작합니다."),
    ],
    bank: [
      t("Business filing", "법인 서류 확인"),
      t("Demo Bank", "모의 은행"),
      t("Check filing B-017 for Hanbit", "한빛상사 B-017 접수 여부만 조회"),
      t("Filing B-017 was received.", "B-017 서류가 접수되었습니다."),
    ],
    phone: [
      t("Phone inquiry", "전화 문의"),
      t("Demo Mobile", "모의 통신사"),
      t("Ask about the Basic plan", "기본 요금제 문의만 허용"),
      t(
        "Inquiry authorized. No plan changes.",
        "요금제 문의만 확인했습니다. 변경할 수 없습니다.",
      ),
    ],
    qr: [
      t("QR check-in", "QR 창구 확인"),
      t("Civic Center", "모의 민원센터"),
      t("Find the desk for Q-105", "대기표 Q-105 창구만 조회"),
      t("Please go to desk 4.", "4번 창구로 가세요."),
    ],
  })[k];
const eventLabel = (e) =>
  ({
    review: t("Request prepared", "신청서 준비"),
    active: t("Active", "사용 가능"),
    spent: t("Completed", "사용 완료"),
    revoked: t("Revoked", "철회됨"),
    waiting: t("Waiting for consent", "동의 대기"),
    denied: t("Declined", "거절됨"),
    expired: t("Expired", "만료됨"),
    issued: t("Delegation issued", "위임 발급"),
    consent: t("Sharing allowed", "제공 동의"),
    verified: t("Verified and used", "확인 및 사용 완료"),
    withdrawn: t("Consent withdrawn", "동의 철회"),
    mismatch: t(
      "Receipt mismatch · issuance frozen",
      "영수증 불일치 · 발급 정지",
    ),
    paused: t("All delegations stopped", "전체 정지"),
    linked: t("Agent linked", "AI 연결"),
    connected: t("Account linked", "기관 계정 연결"),
    policy: t("Company policy updated", "회사 규칙 변경"),
    invalid: t("Invalid request blocked", "잘못된 요청 차단"),
    escalated: t("Manager review requested", "관리자 검토 요청"),
    setup: t("Complete the setup first.", "먼저 등록을 완료하세요."),
    cooldown: t(
      "Three declines. New requests from this AI are paused for 24 hours.",
      "3회 거절로 해당 AI의 새 요청을 24시간 중지합니다.",
    ),
    blocked: t(
      "Not verified. Check the request and try again.",
      "확인할 수 없습니다. 요청을 확인하세요.",
    ),
  })[e] || e;
const live = (m) => ["active", "waiting", "review"].includes(m.status);
const current = () => state.grants.find((m) => m.id === activeId);
const deadline = (m) => Math.min(m.until, m.waitUntil ?? Infinity);
const expiryLabel = (m) =>
  (m.status === "waiting"
    ? t("Consent deadline", "동의 마감")
    : t("Expires", "만료")) +
  " " +
  fmt(deadline(m)) +
  " KST";
function scheduleExpiry() {
  clearTimeout(expiryTimer);
  const next = state.grants.reduce(
    (n, m) => (live(m) ? Math.min(n, deadline(m)) : n),
    Infinity,
  );
  if (Number.isFinite(next))
    expiryTimer = setTimeout(refreshExpired, Math.max(50, next - Date.now()));
}
async function refreshExpired() {
  clearTimeout(expiryTimer);
  if (!state) return;
  if (busy) {
    expiryTimer = setTimeout(refreshExpired, 100);
    return;
  }
  if (!state.grants.some((m) => live(m) && deadline(m) <= Date.now()))
    return scheduleExpiry();
  busy = true;
  const m = current();
  if (dialog.open && m && live(m) && deadline(m) <= Date.now())
    finish("expired");
  try {
    await api("state");
    if (view !== "settings") render();
  } catch {
    expiryTimer = setTimeout(refreshExpired, 5000);
    announce(
      t(
        "Could not refresh. Reload to check status.",
        "상태를 확인하지 못했습니다. 새로고침하세요.",
      ),
    );
  } finally {
    busy = false;
  }
}
async function localRequest(path, data) {
  const res = await fetch(
    "/v1/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  if (!res.ok) throw Error("session");
  return res.json();
}
async function api(path, data) {
  const result = await (demo || localRequest)(path, data);
  if (result.state) {
    state = result.state;
    templates = result.templates;
    image = result.image;
    scheduleExpiry();
  }
  return result;
}
function announce(message) {
  if (dialog.open) {
    $("#error").textContent = message;
    return;
  }
  clearTimeout(timer);
  $("#notice").textContent = message;
  timer = setTimeout(() => ($("#notice").textContent = ""), 4200);
}
const bigTool = () => tool("big", t("Large text", "큰 글씨"), "Aa");
const readTool = () =>
  tool(
    "read",
    t("Read aloud or stop", "음성 안내 시작 또는 정지"),
    icon("sound"),
  );
function render() {
  document.documentElement.lang = ko ? "ko" : "en";
  document.documentElement.classList.toggle("big", big);
  const title = t("My delegations", "내 위임 관리");
  $("header").innerHTML =
    `${demo ? `<p class="practice"><b>${t("Practice demo", "연습용 데모")}</b> ${t("Everything here is made up. This is not the real portal.", "모두 지어낸 내용입니다. 실제 포털이 아닙니다.")}</p>` : ""}<div class="wrap">
  ${button("home", `<svg viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="5.4" stroke-linecap="round"><path d="M16 16 25 7a7 7 0 0 1 10 10l-9 9"/><path stroke="#38a676" d="m24 24-9 9A7 7 0 0 1 5 23l9-9"/><path d="M14 26 26 14"/></svg>YesMyAgent`, "logo")}
  <nav class="tabs">${[
    ["home", t("Workspace", "홈")],
    ["activity", t("Activity", "활동 기록")],
    ["settings", t("Settings", "설정")],
  ]
    .map(([id, txt]) => button(id, txt, view === id ? "current" : ""))
    .join("")}</nav>
  <div class="tools">${bigTool()}${readTool()}${button("language", icon("globe") + t("한국어", "English"), "lang")}${button("settings", "MK", "avatar")}</div></div>`;
  const top = `<div class="line"><div class="left"><h1 tabindex="-1">${view === "home" ? title : view === "settings" ? t("Settings", "설정") : t("Activity", "활동 기록")}</h1><span class="chip demo">${demo ? t("Web demo", "웹 데모") : t("Local demo", "로컬 시연")}</span></div>
    ${view === "home" ? button("stop", icon("pause") + t("Stop all", "모두 정지")) : ""}</div>`;
  const active = state.grants.filter(live);
  const hero = active.find((m) => m.kind === "show");
  $("main").innerHTML =
    top +
    (state.frozen ? banner(eventLabel("mismatch"), true) : "") +
    (view === "settings"
      ? settings()
      : view === "activity"
        ? activity()
        : `${state.suspended ? `<div class="block">${banner(t("All activity stopped. Set up your demo account to continue.", "전체 정지 상태입니다. 다시 등록하세요."), true)}</div>` : ""}
  <section class="hero"><img src="./ticket.svg" alt=""><div>
    <div class="label"><i class="dot"></i>${state.suspended ? t("Setup required", "등록 필요") : agentName(state.agent) + "　/　" + t("Personal", "개인")}</div>
    <h2>${task("show")[0]}</h2><p>${task("show")[1]}　·　${t("Booking R-204", "예약 R-204")}</p>
    ${button("new:show", (state.suspended ? t("Set up account", "등록하기") : hero ? t("Continue request", "요청 이어가기") : t("Review request", "요청 검토")) + icon("arrow"), "")}
  </div></section>
  <h2>${t("More ways to delegate", "다른 업무 맡기기")}</h2>
  <div class="scenarios">${["bank", "phone", "qr"].map((k) => button("new:" + k, `<div class="line">${tile(k)}${icon("launch")}</div><b>${task(k)[0]}</b><span>${task(k)[1]} · ${k === "bank" ? "B-017" : k === "phone" ? t("One-time code", "일회용 번호") : t("Front desk", "현장 창구")}</span>`, "card")).join("")}</div>
  <div class="line section"><h2>${t("Active delegations", "진행 중인 위임")} · ${active.length}</h2>${button("activity", t("View activity", "기록 보기") + icon("right"), "quiet")}</div>
  <div class="panel">${active.length ? active.map(grantRow).join("") : `<div class="item">${tile("shield")}<div><strong>${t("Nothing active yet", "현재 진행 중인 위임이 없습니다")}</strong><small>${t("Choose a task above to try a simulated request.", "위의 업무를 골라 모의 요청을 시작하세요.")}</small></div></div>`}</div>
  <div class="line block"><span class="note">${t("Fictional accounts · No real permissions or transactions", "가상 계정 · 실제 권한 부여나 거래 없음")}</span>${button("settings", t("Try setup", "등록 체험") + icon("right"), "quiet")}</div>`);
  if (demo) {
    $("main").insertAdjacentHTML(
      "beforeend",
      `<footer class="line block note"><span>${t("Simulated data only. Reload to start over.", "가상 데이터만 사용하세요. 새로고침하면 초기화됩니다.")}</span><span><a href="https://github.com/hwkim0527/relay-delegation-lab" target="_blank" rel="noopener noreferrer">GitHub ↗</a> · <a href="./licenses.txt" target="_blank" rel="noopener">${t("Licenses", "라이선스")}</a></span></footer>`,
    );
  }
}
function grantRow(m) {
  return `<div class="item">${tile(m.kind)}<div><strong>${task(m.kind)[0]}</strong><small>${eventLabel(m.status)} · ${m.left}/${m.max} ${t("left", "남음")} · ${expiryLabel(m)}</small></div>
  <div class="end">${button("open:" + m.id, t("Open", "열기"), "quiet")} ${button("revoke:" + m.id, t("Revoke", "철회"), "btn danger")}</div></div>`;
}
function settings() {
  return `<div class="stack block">
  ${banner(t("Start with a pre-linked demo profile or repeat the three setup steps. No biometrics are collected.", "미리 연결된 데모 계정입니다. 3단계 등록을 다시 체험할 수 있습니다. 생체정보를 받지 않습니다."))}
  <div class="panel pad stack"><h2>${t("Personal profile", "개인 계정")}</h2>
  ${details([
    [t("Account", "계정"), t("Minseo Kim · demo", "김민서 · 시연")],
    [
      t("Connected AI", "연결된 AI"),
      state.suspended ? "—" : agentName(state.agent),
    ],
  ])}
  ${actions(button("stop", t("Restart setup", "처음부터 등록")) + primary("agent", state.suspended ? t("Continue setup", "등록 이어가기") : t("Change AI", "AI 변경")))}</div>
  <div class="panel pad stack"><h2>${t("Hanbit · Company policy", "한빛상사 · 회사 규칙")}</h2>
  <p>${t("Only Hanbit AI can check B-017. Removing the finance role revokes its open requests.", "한빛 업무 AI만 B-017을 조회합니다. 재무팀 권한을 끄면 해당 위임이 철회됩니다.")}</p>
  <label class="consent"><input id="employee" type="checkbox" ${state.employee ? "checked" : ""}>${t("Finance role enabled", "재무팀 권한 활성화")}</label>
  <label>${t("Daily checks (Korea time)", "하루 조회 한도 (한국 시간)")}<select id="cap">${Array.from({ length: 10 }, (_, i) => `<option ${state.cap === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>
  ${button("policy", t("Save company policy", "회사 규칙 저장"))}</div>
  <div class="panel pad stack"><h2>${t("Demo session", "시연 세션")}</h2><p>${t("Reset clears simulated records, receipts and restrictions in this browser session.", "초기화하면 이 세션의 시연 기록과 영수증, 제한을 모두 지웁니다.")}</p>${button("reset", t("Reset demo", "시연 초기화"), "btn danger")}</div></div>`;
}
function activity() {
  return `<div class="block stack"><div class="panel">${state.log.map((e) => `<div class="item">${tile(e.kind || "clock")}<div><strong>${eventLabel(e.type)}</strong><small>${e.kind ? task(e.kind)[0] + " · " + e.id.slice(0, 8) : "YesMyAgent"}</small></div><small class="end">${fmt(e.at)} KST</small></div>`).join("") || `<p class="pad">${t("No activity yet.", "아직 기록이 없습니다.")}</p>`}</div>
  <h2>${t("Institution receipts", "기관 영수증")}</h2><div class="panel">${state.receipts.map((r) => `<div class="item"><div><strong>${r.action}</strong><small>${r.id}</small></div><small class="end">${fmt(r.at)} KST</small></div>`).join("") || `<p class="pad">${t("No receipts yet.", "아직 영수증이 없습니다.")}</p>`}</div>
  ${button("home", t("Back to workspace", "홈으로"))}</div>`;
}
function close() {
  window.speechSynthesis?.cancel();
  dialog.close();
  activeId = "";
  render();
}
function modal(
  title,
  description,
  content,
  buttons,
  role = t("Demo · Owner", "시연 · 위임자"),
) {
  window.speechSynthesis?.cancel();
  dialog.innerHTML = `<div class="line top"><small>${role}</small><div class="tools">${bigTool()}${readTool()}${tool("close", t("Close", "닫기"), icon("close"))}</div></div>
  <div id="readable"><h2 id="dialog-title" tabindex="-1">${title}</h2><p class="small">${description}</p><div class="stack">${content}</div></div>
  <div id="error" role="alert" class="alert"></div>${actions(buttons)}`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  // Replacing the card removes the focused button, so start each step at its title.
  $("#dialog-title").focus({ preventScroll: true });
}
// Page controls are rebuilt on every render. Remember them by command, not element.
const pageButtons = (command) =>
  [...document.querySelectorAll("header [data-do], main [data-do]")].filter(
    (b) => b.dataset.do === command && b.getClientRects().length,
  );
function restoreFocus() {
  if (dialog.open || document.activeElement !== document.body) return;
  const same = opener ? pageButtons(opener.command) : [];
  (same[opener?.index] || same[0] || $("h1"))?.focus({ preventScroll: true });
}
function say() {
  const synth = window.speechSynthesis;
  const fail = () =>
    announce(
      t(
        "No voice available. Check system speech settings or use large text.",
        "음성을 사용할 수 없습니다. 시스템 음성을 확인하거나 큰 글씨를 이용하세요.",
      ),
    );
  if (!synth) return fail();
  if (synth.speaking) {
    synth.cancel();
    return;
  }
  const sharing =
    dialog.open && $("#share")
      ? $("#share").checked
        ? t(" Sharing selected.", " 제공 동의 선택됨.")
        : t(" Sharing not selected.", " 제공 동의 미선택.")
      : "";
  const speech = new SpeechSynthesisUtterance(
    (dialog.open ? $("#readable") : $("main")).innerText + sharing,
  );
  speech.lang = ko ? "ko-KR" : "en-US";
  const voices = synth.getVoices();
  const voice =
    voices.find((v) => v.localService && v.lang.startsWith(ko ? "ko" : "en")) ||
    voices.find((v) => v.localService);
  if (voice) speech.lang = voice.lang;
  if (!voice) return fail();
  speech.voice = voice;
  speech.rate = 0.94;
  speech.onerror = (e) => {
    if (!["canceled", "interrupted"].includes(e.error)) fail();
  };
  lastSpeech = speech;
  synth.speak(speech);
}
function setup() {
  const step = state.setup;
  const title = [
    t("Confirm your demo identity", "시연 본인 확인"),
    t("Simulate a passkey", "패스키 인증 체험"),
    t("Connect an AI", "AI 연결"),
  ][Math.min(step, 2)];
  modal(
    title,
    t(
      "Demo only. No ID, password or fingerprint required.",
      "가상 체험입니다. 신분증·비밀번호·지문이 필요 없습니다.",
    ),
    step < 2
      ? banner(
          step === 0
            ? t("Minseo Kim · Test account", "김민서 · 테스트 계정")
            : t(
                "This button simulates a device unlock.",
                "버튼으로 기기 잠금 해제를 시연합니다.",
              ),
        )
      : `<label>${t("Select agent", "AI 선택")}<select id="agent">${["assistant-a", "assistant-b"].map((k) => `<option value="${k}" ${state.agent === k ? "selected" : ""}>${agentName(k)}</option>`).join("")}</select></label>
    <p class="small">${t("Only asks for approval. Switching agents revokes open showtime delegations.", "승인 신청만 가능합니다. 변경하면 이전 AI의 공연 위임은 철회됩니다.")}</p>`,
    primary(
      "next",
      step < 2
        ? t("Confirm and continue", "확인하고 계속")
        : t("Link agent", "AI 연결"),
    ),
    t("Demo setup", "시연 등록") + ` · ${Math.min(3, step + 1)}/3`,
  );
}
const no = () => button("decline", t("Decline", "거절"), "btn danger");
const consentText = (
  k,
) => `<label class="consent"><input type="checkbox" id="share">${t("Share the verification result with ", "확인 결과 제공에 동의합니다 · ")}${task(k)[1]}</label>
<p class="note">${t("To verify this task, the desk receives the decision, action, receipt ID and time until the demo ends. You may refuse and contact the desk yourself.", "업무 권한 확인을 위해 해당 기관에 판정·업무·확인 번호·시각을 시연 종료까지 제공합니다. 거절할 수 있고 직접 문의할 수 있습니다.")}</p>`;
function review(m) {
  const [title, org, scope] = task(m.kind);
  const desk = m.agent === "unknown";
  modal(
    title,
    desk
      ? t(
          "Create a single-use handoff. The desk must ask you again.",
          "일회용 요청을 만듭니다. 창구에서 다시 동의를 요청합니다.",
        )
      : t(
          "Approve only if you asked for this. No payments or changes.",
          "직접 요청한 경우에만 승인하세요. 결제·변경은 불가합니다.",
        ),
    details([
      [
        t("Requested by", "신청 주체"),
        desk
          ? t("You · assisted inquiry", "본인 · 문의 위임")
          : agentName(m.agent),
      ],
      [t("Institution", "확인 기관"), org],
      [t("Task", "업무"), scope],
      [
        t("Limit", "제한"),
        `<span id="limit">${m.kind === "phone" ? t("Once · 10 min", "1회 · 10분") : m.kind === "qr" ? t("Once · 2 min", "1회 · 2분") : t("Once · 30 min", "1회 · 30분")}</span>`,
      ],
    ]) +
      (m.kind === "show"
        ? `<fieldset aria-label="${t("Usage limit", "사용 횟수")}"><button data-do="count:1" aria-pressed="true">${t("Just once", "이번 한 번")}</button><button data-do="count:5" aria-pressed="false">${t("5 checks · 24h", "5회 · 24시간")}</button></fieldset>`
        : "") +
      (desk
        ? banner(
            t(
              "Confirms your permission only. The identity of the caller or AI is unknown.",
              "문의 위임만 확인합니다. 전화 상대나 AI의 신원은 확인하지 않습니다.",
            ),
            true,
          )
        : consentText(m.kind) +
          `<p class="note">${t("Leave unchecked to decide later. No changes or payments.", "선택하지 않으면 제공 결정을 미룹니다. 변경과 결제는 불가합니다.")}</p>`),
    no() +
      primary(
        "approve",
        desk ? t("Create pass", "발급") : t("Approve", "승인"),
      ),
    m.kind === "bank" ? t("Hanbit · Finance", "한빛상사 · 재무팀") : undefined,
  );
}
function showGrant() {
  const m = current();
  if (!m || !live(m)) return finish(m?.status || "expired");
  if (m.status === "review") return review(m);
  const [title, org, scope] = task(m.kind);
  if (m.status === "waiting") {
    modal(
      t("Allow this check?", "이 확인을 허용할까요?"),
      `${org} · ${scope}`,
      banner(
        m.agent === "unknown"
          ? t(
              "Only confirm if this is the desk you contacted. This does not identify an AI.",
              "직접 연락한 창구인지 확인하세요. AI의 신원은 확인되지 않습니다.",
            )
          : agentName(m.agent),
        true,
      ) +
        consentText(m.kind) +
        `<p class="note">${expiryLabel(m)} · ${m.left} ${t("check(s) left", "회 남음")}</p>`,
      no() + primary("approve", t("Confirm sharing", "제공 확인")),
    );
    return;
  }
  if (m.code) {
    const phone = m.kind === "phone";
    modal(
      phone
        ? t("One-time phone code", "일회용 전화 번호")
        : t("Show this QR at the desk", "창구에 QR 제시"),
      `${org} · ${scope}`,
      (phone
        ? `<div class="number">${m.code.slice(0, 3)} ${m.code.slice(3)}</div>
     <label>${t("Simulated agent · enter code", "모의 상담원 · 번호 입력")}<input id="code" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="000000"></label>
     <label>${t("Customer on file", "등록 고객")}<select id="customer"><option value="1234">${t("Demo customer", "가상 고객")} ••1234</option><option value="8888">${t("Other customer", "다른 고객")} ••8888</option></select></label>
     ${button("fill", t("Fill demo code", "시연 번호 자동 입력"), "quiet")}`
        : `<img id="qr-img" src="${image}" alt="${t("One-time desk pass", "일회용 창구 확인 QR")}"><label class="note">${t("Use the displayed QR or choose a saved QR image.", "표시된 QR을 읽거나 저장한 QR 이미지를 선택하세요.")}<input type="file" id="upload" accept="image/png,image/jpeg"></label>`) +
        `<p class="note">${t("Single use · expires", "1회용 · 만료")} ${fmt(m.until)} KST · ${t("Owner confirmation required.", "본인 확인 필요")}</p>`,
      button("revoke:" + m.id, t("Revoke", "철회")) +
        primary(
          "present",
          phone ? t("Check code", "번호 확인") : t("Scan QR", "QR 읽기"),
        ),
      t("Demo · Service desk", "시연 · 창구"),
    );
    return;
  }
  if (!state.links.includes(m.kind)) {
    return modal(
      t("Connect customer account", "기관 계정 연결"),
      org,
      banner(
        t(
          "Confirm the matching demo customer at this institution.",
          "이 기관의 가상 고객 계정과 연결합니다.",
        ),
      ),
      button("close", t("Later", "나중에")) +
        primary("connect", t("Link account", "연결하기")),
    );
  }
  modal(
    title,
    scope,
    details([
      [t("Institution", "기관"), org],
      [t("Valid until", "기한"), fmt(m.until) + " KST"],
      [t("Remaining", "남은 횟수"), m.left + "/" + m.max],
    ]) +
      (m.consent
        ? button(
            "withdraw",
            t("Withdraw sharing consent", "제공 동의 철회"),
            "quiet",
          )
        : banner(
            t(
              "Issued without sharing. The desk cannot act until you consent.",
              "위임은 발급됐지만 동의 전에는 기관에서 처리할 수 없습니다.",
            ),
            true,
          )),
    button("revoke:" + m.id, t("Revoke", "철회"), "btn danger") +
      primary(
        "use",
        m.consent
          ? t("Check again", "다시 조회")
          : t("Review sharing", "동의 검토"),
      ),
  );
}
function finish(status) {
  if (status === "expired" || current()?.status === "expired")
    return modal(
      t("Request expired", "요청 시간이 지났습니다"),
      t(
        "The deadline has passed. Start a new request.",
        "기한이 지났습니다. 새 요청을 시작하세요.",
      ),
      "",
      primary("close", t("Done", "완료")),
    );
  const note =
    status === "escalated"
      ? t(
          "Check the finance role and daily limit in Settings. The bank received nothing.",
          "설정에서 재무팀 권한과 한도를 확인하세요. 은행에는 전달되지 않았습니다.",
        )
      : t("No further action was taken.", "추가 업무는 진행되지 않았습니다.");
  modal(eventLabel(status), note, "", primary("close", t("Done", "완료")));
}
async function readQR() {
  const file = $("#upload").files[0];
  if (file?.size > 5000000) return "";
  const img = file ? await createImageBitmap(file) : $("#qr-img");
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  canvas.width = img.width * scale;
  canvas.height = img.height * scale;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const decoded = window.jsQR(data.data, data.width, data.height)?.data;
  return /^relay:[a-f0-9-]{36}$/.test(decoded || "") ? decoded : "";
}
async function use(extra = {}) {
  const m = current();
  const { org, account, subject, action } = templates[m.kind];
  // A phone or QR check must finish with the operation that showed the code.
  const op = m.presented || crypto.randomUUID();
  const payload = {
    id: m.id,
    op,
    org,
    account,
    subject,
    action,
    agent: m.agent,
    ...extra,
  };
  let r;
  try {
    r = await api("verifications", payload);
  } catch {
    r = await api("verifications", payload);
  }
  await api("state");
  render();
  if (r.status === "waiting") return showGrant();
  if (r.status === "replayed")
    return modal(
      t("Already processed", "처리된 요청"),
      t(
        "The original receipt is available under Activity. No second use was charged.",
        "활동 기록에서 기존 영수증을 확인하세요. 중복 차감되지 않았습니다.",
      ),
      "",
      primary("close", t("Done", "완료")),
    );
  if (r.status !== "verified") {
    if (current()?.code && dialog.open) return announce(eventLabel("blocked"));
    return finish(r.status);
  }
  const after = current();
  modal(
    task(m.kind)[3],
    task(m.kind)[1] + " · " + t("Demo receipt", "시연 영수증"),
    banner(
      m.agent === "unknown"
        ? t(
            "Permission confirmed · AI identity unknown",
            "위임 확인 · AI 신원 미확인",
          )
        : t("Verified · one check used", "확인 완료 · 1회 사용"),
    ) +
      details([
        [t("Receipt", "확인 번호"), r.receipt.id.slice(0, 8)],
        [t("Checked", "확인 시각"), fmt(r.receipt.at) + " KST"],
        [t("Remaining", "남음"), `${after.left}/${m.max}`],
      ]) +
      (after.left
        ? button(
            "revoke:" + m.id,
            t("Revoke remaining checks", "남은 위임 철회"),
            "quiet",
          )
        : ""),
    (after.left ? button("use", t("Check again", "다시 조회")) : "") +
      primary("close", t("Done", "완료")),
  );
}
async function handle(command) {
  const [id, value] = command.split(":");
  $("#notice").textContent = "";
  if (id === "big") {
    big = !big;
    preference("big", big ? "yes" : "no");
    document.documentElement.classList.toggle("big", big);
    document.querySelectorAll("[data-do=big]").forEach((b) => {
      b.classList.toggle("pressed", big);
      b.setAttribute("aria-pressed", String(big));
    });
    return;
  }
  if (id === "read") return say();
  window.speechSynthesis?.cancel();
  if (id === "close") return close();
  if (id === "language") {
    ko = !ko;
    preference("lang", ko ? "ko" : "en");
    if (demo && requested) history.replaceState(null, "", location.pathname);
    return render();
  }
  if (["home", "activity", "settings"].includes(id)) {
    view = id;
    await api("state");
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (id === "agent") return setup();
  if (id === "next") {
    const r = await api("agents/link", {
      step: state.setup,
      agent: $("#agent")?.value,
    });
    if (r.status !== "ok") return finish(r.status);
    if (state.setup < 3) return setup();
    view = "home";
    close();
    return announce(eventLabel("linked"));
  }
  if (id === "policy") {
    await api("company", {
      enabled: $("#employee").checked,
      cap: Number($("#cap").value),
    });
    render();
    return announce(eventLabel("policy"));
  }
  if (id === "reset" || id === "stop") {
    const reset = id === "reset";
    return modal(
      reset
        ? t("Reset the demo?", "시연을 초기화할까요?")
        : t("Stop every delegation?", "모든 위임을 정지할까요?"),
      reset
        ? t(
            "This deletes the entire simulated session.",
            "시연 내역을 모두 지웁니다.",
          )
        : t(
            "Pending requests stop immediately. Repeat setup to resume. Completed checks stay in Activity.",
            "대기 중인 요청도 정지됩니다. 다시 등록해야 사용할 수 있으며 완료한 기록은 유지됩니다.",
          ),
      "",
      button("close", t("Cancel", "취소")) +
        primary(
          reset ? "clear" : "pause",
          reset ? t("Reset", "초기화") : t("Stop all", "모두 정지"),
        ),
    );
  }
  if (id === "clear" || id === "pause") {
    await api(id === "clear" ? "reset" : "mandates/revoke-all", {});
    const restart = view === "settings" && id === "pause";
    view = "home";
    close();
    if (restart) setup();
    return;
  }
  if (id === "new") {
    const r = await api(
      ["phone", "qr"].includes(value) ? "codes" : "requests",
      { kind: value },
    );
    if (r.status === "setup") return setup();
    if (!r.id) return finish(r.status);
    activeId = r.id;
    render();
    return showGrant();
  }
  if (id === "open") {
    await api("state");
    activeId = value;
    return showGrant();
  }
  if (id === "count") {
    dialog
      .querySelectorAll("fieldset button")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.do === command)),
      );
    $("#limit").textContent =
      value === "5"
        ? t("5 checks · 24h", "5회 · 24시간")
        : t("Once · 30 min", "1회 · 30분");
    return;
  }
  if (id === "fill") {
    $("#code").value = current().code;
    return;
  }
  if (id === "present") {
    if (current().kind === "phone")
      return use({ code: $("#code").value, customer: $("#customer").value });
    const code = await readQR().catch(() => "");
    if (!code)
      return announce(
        t(
          "Choose a readable YesMyAgent QR image.",
          "읽을 수 있는 YesMyAgent QR 이미지를 선택하세요.",
        ),
      );
    return use({ code });
  }
  if (id === "connect") {
    await api("institutions/" + activeId + "/link", {});
    return current().consent ? use() : showGrant();
  }
  if (id === "use") return use();
  if (id === "decline" || id === "approve") {
    const allow = id === "approve",
      consent = $("#share")?.checked === true;
    if (allow && current().status === "waiting" && !consent)
      return announce(
        t(
          "Choose sharing or decline this request.",
          "제공 동의를 선택하거나 요청을 거절하세요.",
        ),
      );
    const count = dialog.querySelector('[data-do="count:5"][aria-pressed=true]')
      ? 5
      : 1;
    const r = await api("requests/" + activeId + "/decision", {
      allow,
      consent,
      count,
    });
    render();
    if (r.status !== "active") return finish(r.status);
    if (
      current().consent &&
      (current().presented || state.links.includes(current().kind))
    )
      return use();
    return showGrant();
  }
  if (id === "withdraw" || id === "revoke") {
    const r = await api("mandates/" + (value || activeId) + "/" + id, {});
    close();
    return announce(eventLabel(r.status));
  }
}
document.addEventListener("click", async (e) => {
  const pressed = e.target.closest("button");
  const command = pressed?.dataset.do;
  if (!command || busy) return;
  busy = true;
  if (!dialog.open)
    opener = { command, index: pageButtons(command).indexOf(pressed) };
  try {
    await handle(command);
  } catch (err) {
    console.error(err);
    announce(
      demo
        ? t(
            "Could not finish. Reload to restart the demo.",
            "처리하지 못했습니다. 새로고침하면 체험을 다시 시작합니다.",
          )
        : t(
            "Could not finish. Reload to check activity before trying again.",
            "처리하지 못했습니다. 새로고침 후 활동 기록을 확인하세요.",
          ),
    );
  } finally {
    busy = false;
    restoreFocus();
  }
});
dialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  if (busy) return;
  close();
  restoreFocus();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) window.speechSynthesis?.cancel();
  else void refreshExpired();
});
window.addEventListener("pageshow", () => void refreshExpired());
window.speechSynthesis?.getVoices();
async function start() {
  try {
    await api("state");
    render();
  } catch {
    $("main").textContent =
      "Demo unavailable. Reload this page. / 새로고침하세요.";
  }
}
start();
