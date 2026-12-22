import { initializeApp } from "firebase/app";
import {
  initializeAuth,
  browserSessionPersistence,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  sendEmailVerification,
  sendPasswordResetEmail,
} from "firebase/auth";
import {
  getFirestore,
  connectFirestoreEmulator,
  collection,
  doc,
  getDocFromServer,
  onSnapshot,
  query,
  limit,
  where,
  orderBy,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { challenge, readLink, verify } from "../../packages/proof/proof.ts";

const DEMO = "https://hwkim0527.github.io/relay-delegation-lab/";
const SOURCE =
  "https://github.com/hwkim0527/relay-delegation-lab/tree/main/packages/proof";
const MINUTE = 60000;

const app = initializeApp(CONFIG);
// Email sign-in only. No popup resolver, so no third-party script or frame.
const auth = initializeAuth(app, { persistence: browserSessionPersistence });
const db = getFirestore(app);
if (EMULATORS) {
  connectAuthEmulator(auth, "http://127.0.0.1:" + EMULATORS.auth, {
    disableWarnings: true,
  });
  connectFirestoreEmulator(db, "127.0.0.1", EMULATORS.firestore);
}

// The address Firebase sends account mail from unless a custom domain is set.
const SENDER = `noreply@${CONFIG.projectId}.firebaseapp.com`;

const $ = (s) => document.querySelector(s);
const main = $("main");
let en =
  (new URL(location.href).searchParams.get("lang") || navigator.language).slice(
    0,
    2,
  ) !== "ko";
const t = (ko, eng) => (en ? eng : ko);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const btn = (key, label, css = "") =>
  `<button type="button" data-cmd="${esc(key)}" class="${css}">${label}</button>`;
let fade;
const notice = (text) => {
  clearTimeout(fade);
  $("#message").textContent = text;
};
// Good news goes away by itself, so it cannot be mistaken for the current state.
const done = (text) => {
  notice(text);
  fade = setTimeout(() => notice(""), 6000);
};
const fmt = (time) =>
  new Date(time).toLocaleString(en ? "en-GB" : "ko-KR", {
    timeZone: "Asia/Seoul",
    hourCycle: "h23",
  }) + " KST";
const clock = (time) => {
  const at = new Date(time).toLocaleTimeString(en ? "en-GB" : "ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  return t(`${at}까지 (한국 시간)`, `${at} KST`);
};
const ref = (path, id) => doc(db, path, id);

let ready = !!EMULATORS,
  register = false,
  section = "personal",
  user = null,
  admin = false,
  institution,
  agents = [],
  rows = [],
  draft = null,
  loaded = false,
  stale = false,
  broken = false,
  busy = false,
  front = false, // requests are shown first on this tab
  round = 0,
  stops = [],
  timer;
const signed = new Map(); // grant and key -> did this key sign this request
const receipts = new Map();

const words = {
  company: ["회사", "Company"],
  bank: ["은행", "Bank"],
  other: ["기타 기관", "Other institution"],
  filing: ["서류 접수 여부 조회", "Check filing status"],
  booking: ["예약 시간 조회", "Check booking time"],
  queue: ["대기 순번 조회", "Check queue position"],
  pending: ["관리자 심사 중", "Pending review"],
  denied: ["등록 거절", "Registration declined"],
  active: ["승인된 기관", "Approved institution"],
  suspended: ["승인 정지", "Suspended"],
  revoked: ["거절 또는 취소", "Declined or revoked"],
};
const text = (key) =>
  Object.hasOwn(words, key) ? t(...words[key]) : t("알 수 없음", "Unknown");
const options = (keys) =>
  keys.map((key) => `<option value="${key}">${text(key)}</option>`).join("");

/* Rendering */

// Live updates replace the page content. Keep what the person was typing,
// what they had selected and what they had opened.
function paint(html) {
  const fields = "input[name],select[name]";
  const at = (f) => (f.form?.id || "") + "/" + f.name;
  const kept = new Map(
    [...main.querySelectorAll(fields)].map((f) => [
      at(f),
      f.type === "checkbox" ? f.checked : f.value,
    ]),
  );
  const opened = [...main.querySelectorAll("details[open][id]")].map(
    (d) => d.id,
  );
  const focus = document.activeElement;
  const command = main.contains(focus) && focus.dataset.cmd;
  const field = main.contains(focus) && focus.name && at(focus);
  const caret = field && focus.type === "text" && focus.selectionStart;
  main.innerHTML = html;
  for (const f of main.querySelectorAll(fields)) {
    if (kept.has(at(f)))
      f[f.type === "checkbox" ? "checked" : "value"] = kept.get(at(f));
    if (field && at(f) === field) {
      f.focus({ preventScroll: true });
      if (typeof caret === "number") f.setSelectionRange(caret, caret);
    }
  }
  for (const id of opened)
    document.getElementById(id)?.setAttribute("open", "");
  if (command)
    [...main.querySelectorAll("button")]
      .find((b) => b.dataset.cmd === command)
      ?.focus({ preventScroll: true });
  if (busy) lock(true);
}
const lock = (on) =>
  document.querySelectorAll("button").forEach((b) => (b.disabled = on));

// Things on this tab that need this person to act.
const waiting = () =>
  !loaded
    ? 0
    : rows.filter((d) =>
        section === "admin" ? d.state === "pending" : step(d).act,
      ).length;
function shell() {
  document.documentElement.lang = en ? "en" : "ko";
  document.title =
    (waiting() ? `(${waiting()}) ` : "") +
    "YesMyAgent · " +
    t("위임 관리", "Delegation portal");
  $("#lang").textContent = t("English", "한국어");
  $("#logout").hidden = !user;
  $("#logout").textContent = t("로그아웃", "Sign out");
  const open = $("footer details")?.open;
  $("footer").innerHTML =
    `<div class="stack"><div class="row"><b>YesMyAgent · ${t("시범 운영", "Pilot")}</b>${user ? "" : `<a target="_blank" rel="noopener" href="${DEMO}?lang=${en ? "en" : "ko"}">${t("연습용 데모 구경하기 (다른 사이트) ↗", "Try the practice demo (separate site) ↗")}</a>`}</div>
 <p>${t("AI가 등록된 전자 열쇠를 가졌는지와 본인의 위임 여부만 확인합니다. 실명 확인, 계좌·결제, 기관 내부 시스템과는 연결되지 않습니다. 민감한 정보를 입력하지 마세요.", "This pilot checks that an agent holds a registered key and that its owner agreed. It does not prove legal identity, move money or connect to institutional systems. Do not enter sensitive information.")}</p>
 <details><summary>${t("데이터와 이용 범위", "Data and scope")}</summary><p>${t("Firebase Authentication이 이메일과 로그인 정보를 관리합니다. 서울 Firestore에는 회원 번호, 기관 신청 정보, AI 이름과 공개 열쇠, 업무 종류, 서명, 시각과 처리 기록을 보관합니다. 기관 신청 정보는 운영자와 신청자에게만 보입니다. AI 이름과 공개 열쇠는 본인이 결과 제공에 동의한 기관에만 전달됩니다. 비밀 열쇠는 수집하지 않습니다. 철회해도 이미 생성된 기록은 지워지지 않으며 시범 운영 중에는 자동으로 삭제되지 않습니다.", "Firebase Authentication manages email and sign-in. Firestore in Seoul stores member IDs, institution applications, agent names and public keys, task types, signatures, timestamps and decisions. Only the applicant and the operator see an application. An agent's name and public key reach an institution only after the owner agrees to share. Private keys are never collected. Revocation does not erase history, and pilot records do not delete themselves.")} ${t("문의 및 삭제 요청", "Contact and deletion requests")}: <a href="${esc(CONTACT)}" target="_blank" rel="noopener">${esc(CONTACT.replace(/^mailto:/, ""))}</a></p></details></div>`;
  const licenses = document.createElement("a");
  licenses.href = "./licenses.txt";
  licenses.target = "_blank";
  licenses.rel = "noopener";
  licenses.textContent = t(
    "소프트웨어 라이선스 및 외부 고지 ↗",
    "Software licenses and third-party notices ↗",
  );
  $("footer .stack").append(licenses);
  if (open) $("footer details").open = true;
}

function signin() {
  if (!ready)
    return paint(
      `<div class="grid">${hero()}<section class="box stack"><span class="eyebrow">YESMYAGENT / PILOT</span><h2>${t("로그인 준비 중", "Sign-in is not available yet")}</h2>
 <p>${t("계정 인증 서비스가 연결되면 이곳에서 가입할 수 있습니다. 지금은 연습용 데모에서 절차를 구경할 수 있습니다.", "You can register here once authentication is available. In the meantime, try the practice demo with fictional data.")}</p>
 <a href="${DEMO}?lang=${en ? "en" : "ko"}">${t("연습용 데모 열기 (다른 사이트)", "Open the practice demo (separate site)")} ↗</a>
 ${btn("reload", t("연결 다시 확인", "Check again"))}</section></div>`,
    );
  paint(`<div class="grid">${hero()}
 <section class="box stack"><div class="row"><h2>${register ? t("계정 만들기", "Create account") : t("로그인", "Sign in")}</h2><span class="tag">${t("개인 · 기관", "Individuals & institutions")}</span></div>
 <p>${register ? t("기관 담당자도 개인 계정으로 가입한 후 기관 등록을 신청하세요.", "Institution staff can apply for access after creating a personal account.") : t("기관 업무를 하려면 기관 등록을 신청한 이메일로 로그인하세요. 로그인은 이 탭에서만 유지됩니다.", "For the institution desk, sign in with the email used to apply. Sign-in is specific to this tab.")}</p>
 <form id="account"><label>${t("이메일", "Email")}<input name="email" type="email" required autocomplete="email"></label>
 <label>${t("비밀번호", "Password")}<input name="password" type="password" required minlength="${register ? 12 : 1}" autocomplete="${register ? "new-password" : "current-password"}"></label>
 ${register ? `<small>${t("12자 이상을 사용하세요. 이메일 인증이 필요합니다.", "Use at least 12 characters. Email verification is required.")}</small><label class="check"><input type="checkbox" name="agree" required>${t("아래 데이터 안내를 읽었으며 시범 운영 범위에 동의합니다.", "I have read the data notice and agree to the pilot scope.")}</label>` : ""}
 <button class="primary">${register ? t("가입 및 인증 메일 받기", "Register and send verification") : t("로그인", "Sign in")}</button></form>
 ${btn("flip", register ? t("로그인으로 돌아가기", "Back to sign in") : t("새 계정 만들기", "Create account"))}
 ${!register ? btn("reset", t("비밀번호 재설정 메일 받기", "Send password reset")) : ""}</section></div>`);
}
const hero = () => `<div class="hero"><b class="eyebrow">YESMYAGENT / PILOT</b>
 <h1>${t("네, 제 AI가<br><b>맞습니다.</b>", "Yes, that is<br><b>my agent.</b>")}</h1>
 <p>${t("기관에 온 AI가 정말 내 AI인지, 내가 맡긴 일인지 한 번에 확인해 줍니다.", "Let an institution confirm that the agent in front of it is yours and that you approved this one task.")}</p>
 <ol><li>${t("내 AI의 공개 열쇠를 한 번 등록", "Register your agent's public key once")}</li><li>${t("AI가 서명한 기관 요청만 승인", "Approve only requests your agent signed")}</li><li>${t("기관은 딱 한 번 확인, 양쪽에 영수증", "One check for the institution, a receipt for both")}</li></ol></div>`;

function verification() {
  paint(`<section class="box stack center"><h2>${t("이메일을 확인하세요", "Verify your email")}</h2><p>${esc(user.email)}</p>
 <p>${t("인증 메일의 링크를 누른 뒤 이 화면으로 돌아오세요. 기관용 권한은 별도 승인 후 열립니다.", "Follow the link in your email, then return here. Institution access requires separate approval.")}</p>
 <div class="hint"><b>${t("메일이 보이지 않나요?", "Can't find the email?")}</b><p>${t("스팸함으로 갔을 수 있습니다. 스팸함에서는 링크가 눌리지 않을 수 있으니 먼저 <b>스팸 아님</b>을 눌러 받은편지함으로 옮기세요.", "It may be in your spam folder. Links may not work there, so choose <b>Not spam</b> first to move it to your inbox.")}</p><small>${t("보낸 사람", "Sender")} · <code>${esc(SENDER)}</code></small></div>
 ${btn("check", t("인증 완료 후 계속", "I verified my email"), "primary")}${btn("resend", t("인증 메일 다시 받기", "Resend verification"))}</section>`);
}

/* Delegations */

const deadline = (d) =>
  d.state === "requested"
    ? d.created.toMillis() + 30 * MINUTE
    : ["approved", "shared"].includes(d.state)
      ? d.updated.toMillis() + 5 * MINUTE
      : Infinity;
const status = (d) => (deadline(d) <= Date.now() ? "expired" : d.state);
function deadlineLabel(d) {
  if (d.state === "approved") return t("동의 마감", "Consent deadline");
  if (d.state === "shared") return t("기관 확인 마감", "Check deadline");
  return t("응답 마감", "Response deadline");
}
// Only update the clocks while someone is reading or typing. Do not rebuild
// forms, fetch new documents or reset a decision when a second ticks by.
function tick() {
  clearTimeout(timer);
  if (!user || document.hidden) return;
  const clocks = main.querySelectorAll("time[data-end]");
  for (const node of clocks) {
    const seconds = Math.ceil((Number(node.dataset.end) - Date.now()) / 1000);
    if (seconds <= 0) {
      timer = setTimeout(render, 0);
      return;
    }
    const mm = Math.floor(seconds / 60);
    const ss = String(seconds % 60).padStart(2, "0");
    node.textContent = t(`남은 시간 ${mm}분 ${ss}초`, `${mm}:${ss} left`);
  }
  if (clocks.length) timer = setTimeout(tick, 500);
}
document.addEventListener("visibilitychange", tick);
window.addEventListener("pageshow", tick);
const mine = (d) => d.owner === user.uid;
const registered = (d) => agents.find((a) => a.id === d.agentId);
// The owner trusts their own registration. The institution uses the copy the
// owner agreed to share.
const keyOf = (d) => (mine(d) ? registered(d)?.key : d.agentKey);
const signature = (d) => signed.get(d.id + keyOf(d));
async function inspect() {
  await Promise.all(
    rows.map(async (d) => {
      const key = d.proof && keyOf(d);
      if (key && !signed.has(d.id + key))
        signed.set(d.id + key, await verify(key, d, d.proof));
    }),
  );
}
const valid = (label) => `<p class="proof ok">✓ ${label}</p>`;
const invalid = (label) => `<p class="proof bad">✕ ${label}</p>`;

const facts = (d) => {
  const own = mine(d),
    now = status(d),
    open = ["requested", "approved", "shared"].includes(now),
    bot = own && registered(d);
  return {
    own,
    now,
    open,
    bot,
    stopped: own && open && bot?.state !== "active",
    good: signature(d),
  };
};
// Whose turn it is, told to the person reading. The buttons in grant() use the
// same facts, so this never names a button that is not there.
function step(d) {
  const { own, now, open, bot, stopped, good } = facts(d);
  const say = (tag, line, act = false) => ({ tag, line, act });
  const org = esc(d.orgName);
  if (now === "revoked")
    return own
      ? say(
          t("거절 또는 취소함", "Declined or revoked"),
          t(
            "거절했거나 승인을 취소한 요청입니다. 기관에서 쓸 수 없습니다.",
            "You declined this or took back your approval. The institution cannot use it.",
          ),
        )
      : say(
          t("고객이 거절 또는 취소", "Declined or revoked"),
          t(
            "고객이 거절했거나 승인을 취소했습니다. 이 AI의 요청을 처리하지 마세요.",
            "The member declined or took back the approval. Do not act for this agent.",
          ),
        );
  if (now === "expired")
    return say(
      t("시간 지남", "Expired"),
      own
        ? t(
            "시간이 지나 끝났습니다. 아직 필요하면 기관에서 새로 요청해야 합니다.",
            "Time ran out. If it is still needed, the institution has to ask again.",
          )
        : t(
            "시간이 지나 쓸 수 없습니다. 아직 필요하면 새로 요청하세요.",
            "Time ran out. Send a new request if it is still needed.",
          ),
    );
  if (now === "used")
    return say(
      t("확인 완료", "Checked"),
      own
        ? t(
            `${org}에서 내 승인을 확인했습니다. 이 승인은 다시 쓸 수 없습니다.`,
            `${org} checked your approval. It cannot be used again.`,
          )
        : t(
            "고객의 승인을 확인했습니다. 이 승인은 다시 쓸 수 없습니다.",
            "You checked the member's approval. It cannot be used again.",
          ),
    );
  if (stopped)
    return say(
      t("진행 안 됨", "Blocked"),
      t(
        "정지한 AI의 요청입니다. 더 진행되지 않습니다.",
        "This agent is stopped. The request cannot go further.",
      ),
    );
  if (open && good === false)
    return own
      ? say(
          t("거절하세요", "Decline this"),
          t(
            "내 AI가 보낸 요청이 아닙니다. 거절하세요.",
            "This request did not come from your agent. Decline it.",
          ),
          true,
        )
      : say(
          t("처리하지 마세요", "Do not proceed"),
          t("이 AI의 요청을 처리하지 마세요.", "Do not act for this agent."),
        );
  if (own) {
    if (!good)
      return say(
        t("서명 확인 중", "Checking signature"),
        t(
          "AI의 서명을 확인하고 있습니다.",
          "The agent's signature is being checked.",
        ),
      );
    if (now === "requested")
      return say(
        t("내가 답할 차례", "Your answer needed"),
        t(
          `${org}에서 답을 기다립니다. ${esc(bot.name)}에게 이 일을 맡겼으면 승인하고, 맡긴 적이 없으면 거절하세요.`,
          `${org} is waiting for your answer. Approve if you gave ${esc(bot.name)} this task. Decline if you did not.`,
        ),
        true,
      );
    if (now === "approved")
      return say(
        t("한 번 더 눌러야 함", "One more step"),
        t(
          "승인했지만 기관은 아직 확인할 수 없습니다. 기관에 알리는 데 동의해야 끝납니다.",
          "You approved, but the institution cannot check it yet. Allow disclosure to finish.",
        ),
        true,
      );
    return say(
      t("내 할 일 끝", "Your part is done"),
      t(
        `하실 일은 끝났습니다. 이제 ${org}에서 확인할 차례입니다.`,
        `Nothing more to do. It is ${org}'s turn to check.`,
      ),
    );
  }
  if (now === "requested")
    return say(
      t("고객의 답을 기다리는 중", "Waiting for the member"),
      t(
        "고객에게 물어보는 중입니다. 지금은 누를 것이 없습니다.",
        "The member has been asked. There is nothing to press now.",
      ),
    );
  if (now === "approved")
    return say(
      t("고객의 동의를 기다리는 중", "Waiting for consent"),
      t(
        "고객이 승인했지만 알려도 좋다는 동의가 아직 없습니다. 지금은 누를 것이 없습니다.",
        "The member approved but has not agreed to share it. Nothing to press now.",
      ),
    );
  if (institution?.state !== "active")
    return say(
      t("확인할 수 없음", "Checks paused"),
      t(
        "기관 승인이 정지되어 확인할 수 없습니다. 운영자에게 문의하세요.",
        "This institution is not approved right now. Contact the operator.",
      ),
    );
  if (!good)
    return say(
      t("서명 확인 중", "Checking signature"),
      t(
        "AI의 서명을 확인하고 있습니다.",
        "The agent's signature is being checked.",
      ),
    );
  return say(
    t("지금 확인하세요", "Ready to check"),
    t(
      "고객이 승인했습니다. 아래 버튼을 한 번 누르면 확인이 끝납니다.",
      "The member approved. Press the button below once to finish.",
    ),
    true,
  );
}

function grant(d) {
  const { own, now, open, bot, stopped, good } = facts(d),
    turn = step(d),
    commands = [];
  let proof = "",
    consent = "";
  if (good && !stopped)
    proof = valid(
      own
        ? t(
            "내가 등록한 AI가 이 요청에 서명했습니다.",
            "Your registered agent signed this exact request.",
          )
        : t(
            "고객이 등록한 AI의 서명이 맞습니다.",
            "The signature matches the agent this member registered.",
          ),
    );
  else if (good === false && !stopped)
    proof = invalid(
      own
        ? t("내 AI의 서명이 아닙니다.", "Your agent did not sign this.")
        : t("서명이 맞지 않습니다.", "The signature does not match."),
    );

  if (own && good && !stopped) {
    if (now === "requested") {
      consent = `<label class="check"><input type="checkbox" name="consent-${esc(d.id)}"><span>${t(`${esc(d.orgName)}에 AI 이름, 공개 열쇠, 승인 사실을 알려도 좋습니다.`, `Tell ${esc(d.orgName)} the agent's name, its public key and that I approved.`)}<small>${t("체크하지 않으면 승인만 되고, 기관은 아직 확인할 수 없습니다.", "If you leave this empty, you approve the task but the institution cannot check it yet.")}</small></span></label>`;
      commands.push(btn("approve:" + d.id, t("승인", "Approve"), "primary"));
    }
    if (now === "approved")
      commands.push(
        btn(
          "share:" + d.id,
          t("기관에 알리는 데 동의", "Allow disclosure"),
          "primary",
        ),
      );
  }
  if (own && open)
    commands.push(
      btn(
        "revoke:" + d.id,
        now === "requested" ? t("거절", "Decline") : t("승인 취소", "Revoke"),
        "negative",
      ),
    );
  if (!own && now === "shared" && good && institution?.state === "active")
    commands.push(
      btn(
        "use:" + d.id,
        t("고객의 승인 확인하기 (한 번만)", "Check the approval (once)"),
        "primary",
      ),
    );
  if (now === "used")
    commands.push(btn("receipt:" + d.id, t("영수증 보기", "View receipt")));

  const limit = deadline(d);
  const name = own ? bot?.name : d.agentName;
  return `<article class="box card stack" tabindex="-1" ${turn.act ? 'data-next="true"' : ""}><div class="row"><h2>${text(d.action)}</h2><span class="tag ${turn.act ? "act" : ""}">${turn.tag}</span></div>
 <p class="step">${turn.line}</p>
 <div><b>${own ? esc(d.orgName) : t("회원 번호", "Member") + " · " + esc(d.owner)}</b><p>AI · ${name ? esc(name) : t("고객이 동의하기 전에는 표시하지 않습니다", "hidden until consent")}</p></div>
 ${proof}
 ${Number.isFinite(limit) && open && !stopped ? `<div class="due"><b>${deadlineLabel(d)} · ${clock(limit)}</b><time datetime="${new Date(limit).toISOString()}" data-end="${limit}"></time></div>` : ""}
 ${consent}
 ${commands.length ? `<div class="controls">${commands.join("")}</div>` : ""}${receiptText(d)}
 <small>${t("요청 번호", "Request ID")} <code>${esc(d.id)}</code> · ${fmt(d.created.toMillis())}</small></article>`;
}
function receiptText(d) {
  const r = receipts.get(d.id);
  if (!r) return "";
  const line = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  return `<dl class="receipt">${line(t("영수증", "Check receipt"), `<code>${esc(d.id)}</code>`)}${line(t("기관", "Institution"), esc(r.data.orgName))}${line("AI", esc(r.data.agentName))}${line(t("업무", "Task"), text(r.data.action))}${line(t("확인 시각", "Checked at"), fmt(r.data.at.toMillis()))}</dl>${r.good ? valid(t("영수증의 AI 서명을 다시 확인했습니다.", "The agent's signature in this receipt was checked again.")) : invalid(t("영수증의 AI 서명이 맞지 않습니다. 기관과 확인하세요.", "The agent's signature in this receipt does not match. Contact the institution."))}`;
}

/* Personal */

const instruction = () =>
  t(
    `내 대리 확인에 쓸 전자 열쇠를 준비해 줘. Node.js 20 이상이 필요해.
1. ${location.origin}/agent.mjs 파일을 내려받아. (소스: ${SOURCE})
2. node agent.mjs new 를 실행하고, 나온 공개 열쇠만 알려 줘. 비밀 열쇠 파일은 열거나 옮기거나 보여주지 마.
3. 내가 연결 코드를 주면 node agent.mjs link 연결코드 를 실행해.
4. 기관이 확인 문구를 주면 node agent.mjs sign 확인문구 를 실행해. 표시된 기관과 업무를 나에게 알려 주고, 마지막 줄의 서명을 기관에 전달해.`,
    `Prepare a key so institutions can confirm you act for me. You need Node.js 20 or later.
1. Download ${location.origin}/agent.mjs (source: ${SOURCE}).
2. Run: node agent.mjs new. Tell me only the public key it prints. Never open, move or show the private key file.
3. When I give you a connection code, run: node agent.mjs link CODE
4. When an institution gives you a challenge, run: node agent.mjs sign CHALLENGE. Tell me the institution and task it shows, then give the proof on the last line to the institution.`,
  );
function myAgents() {
  const live = agents.filter((a) => a.state === "active");
  const stopped = agents.filter((a) => a.state !== "active");
  return `<section class="box stack"><h2>${t("내 AI", "My agents")}</h2>
 ${live
   .map(
     (a) =>
       `<div class="agent stack"><div class="row"><b>${esc(a.name)}</b><span class="tag">${t("사용 중", "Active")}</span></div><small>${t("연결 코드", "Connection code")}</small><code>${esc(user.uid)}.${esc(a.id)}</code><div class="controls">${btn("code:" + a.id, t("연결 코드 복사", "Copy connection code"))}${btn("stop:" + a.id, t("이 AI 정지", "Stop this agent"), "negative")}</div></div>`,
   )
   .join("")}
 ${live.length ? `<p>${t("연결 코드를 내 AI에게 알려 주세요. AI는 이 코드를 기관에 제시합니다.", "Give the connection code to your agent. It presents this code to an institution.")}</p>` : `<p>${t("아직 등록한 AI가 없습니다. 아래 순서로 한 번만 등록하세요.", "No agent yet. Register one with the steps below.")}</p>`}
 <details id="add" ${live.length || !loaded ? "" : "open"}><summary>${t("AI 등록하기", "Register an agent")}</summary><div class="stack">
 <p>${t("1. 아래 안내문을 내 AI에게 붙여넣으세요. AI가 전자 열쇠를 만들고 공개 열쇠를 알려 줍니다.", "1. Paste these instructions to your agent. It creates a key and tells you the public part.")}</p>
 <small>${t("내 컴퓨터에서 명령을 실행하고 파일을 보관할 수 있는 AI여야 합니다. 웹에서 대화만 하는 AI는 대개 사용할 수 없습니다.", "The agent must be able to run commands and keep a file on your computer. An ordinary web chat usually cannot.")}</small>
 ${btn("teach", t("AI에게 줄 안내문 복사", "Copy instructions for my agent"))}
 <p>${t("2. AI가 알려 준 공개 열쇠를 등록하세요.", "2. Register the public key your agent gives you.")}</p>
 <form id="agent"><label>${t("AI 이름", "Agent name")}<input type="text" name="name" required minlength="2" maxlength="32" autocomplete="off"></label>
 <label>${t("공개 열쇠", "Public key")}<input type="text" name="key" required pattern="\\s*B[A-Za-z0-9_\\-]{86}\\s*" title="${t("B로 시작하는 87자", "87 characters starting with B")}" autocomplete="off" spellcheck="false"></label>
 <button class="primary">${t("AI 등록", "Register agent")}</button></form></div></details>
 ${stopped.length ? `<details id="stopped"><summary>${t("정지한 AI", "Stopped agents")} (${stopped.length})</summary><p>${stopped.map((a) => esc(a.name)).join(", ")}</p></details>` : ""}
 <details id="member"><summary>${t("내 회원 번호", "My member ID")}</summary><code>${esc(user.uid)}</code></details></section>`;
}

/* Institution */

function desk() {
  if (!loaded) return "";
  const form = (label) =>
    `<form id="apply"><label>${t("기관명", "Institution")}<input type="text" name="name" required minlength="2" maxlength="50"></label><label>${t("구분", "Type")}<select name="kind">${options(["company", "bank", "other"])}</select></label><button class="primary">${label}</button></form>`;
  if (!institution)
    return `<section class="box stack"><h2>${t("기관 등록 신청", "Apply as an institution")}</h2><p>${t("소속 및 권한을 운영자가 별도 확인합니다. 실명 또는 고객정보를 적지 마세요.", "The operator must independently confirm your affiliation and authority. Omit customer data.")}</p>${form(t("등록 신청", "Submit application"))}</section>`;
  const head = `<div class="row"><h2>${esc(institution.name)}</h2><span class="tag">${text(institution.state)}</span></div>`;
  if (institution.state === "denied")
    return `<section class="box stack">${head}<p>${t("신청이 거절되었습니다. 내용을 고쳐 다시 신청할 수 있습니다.", "This application was declined. You can correct it and apply again.")}</p>${form(t("다시 신청", "Apply again"))}</section>`;
  if (institution.state !== "active")
    return `<section class="box stack">${head}<p>${institution.state === "pending" ? t("승인되면 고객의 AI를 확인할 수 있습니다.", "Once approved, you can check your members' agents.") : t("새 요청과 승인 확인이 중지되었습니다.", "New requests and checks are paused.")}</p></section>`;
  if (!draft)
    return `<section class="box stack">${head}<form id="request"><b>${t("1. AI가 제시한 연결 코드 입력", "1. Enter the code the agent presents")}</b>
 <label>${t("연결 코드", "Connection code")}<input type="text" name="code" required autocomplete="off" spellcheck="false"><small>${t("고객의 AI가 알려 주는 코드입니다. 직접 정하는 번호가 아닙니다.", "The member's agent gives you this code. You do not make it up.")}</small></label>
 <label>${t("위임 업무", "Task")}<select name="action">${options(["filing", "booking", "queue"])}</select></label>
 <button class="${rows.some((d) => facts(d).open) ? "" : "primary"}">${t("확인 문구 만들기", "Create challenge")}</button></form></section>`;
  return `<section class="box stack">${head}<form id="send"><b>${t("2. AI에게 확인 문구를 전달하고 서명 받기", "2. Give the challenge to the agent and get its proof")}</b>
 <p>${text(draft.action)}</p><code class="challenge">${esc(challenge(draft))}</code>
 ${btn("challenge", t("확인 문구 복사", "Copy challenge"))}
 <label>${t("AI가 준 서명", "Proof from the agent")}<input type="text" name="proof" required pattern="\\s*[A-Za-z0-9_\\-]{86}\\s*" title="${t("86자", "86 characters")}" autocomplete="off" spellcheck="false"></label>
 <small>${t("보내면 고객에게 승인 요청이 갑니다. 고객은 30분 안에 답해야 합니다.", "The member is asked to approve. The request expires in 30 minutes.")}</small>
 <button class="primary">${t("고객에게 승인 요청 보내기", "Send request")}</button>${btn("discard", t("처음부터 다시", "Start over"))}</form></section>`;
}
const review = (d) =>
  `<article class="box card stack"><div class="row"><h2>${esc(d.name)}</h2><span class="tag">${text(d.state)}</span></div><p>${text(d.kind)} · ${esc(d.email)}</p><code>${esc(d.id)}</code><div class="controls">${d.state === "active" ? btn("suspended:" + d.id, t("정지", "Suspend"), "negative") : btn("active:" + d.id, t("검증 후 승인", "Approve after verification"), "primary") + (d.state === "denied" ? "" : btn("denied:" + d.id, t("거절", "Decline")))}</div></article>`;

// One line at the top of every tab: what to do now, or that there is nothing.
function todo() {
  if (!loaded || broken) return "";
  const count = waiting();
  let line,
    more = "",
    act = true;
  if (section === "admin") {
    act = count > 0;
    line = act
      ? t(
          `심사할 기관이 ${count}곳 있습니다. 담당자를 따로 확인한 뒤 승인하거나 거절하세요.`,
          `Institutions waiting for review: ${count}. Verify the contact separately, then approve or decline.`,
        )
      : t(
          "심사할 기관이 없습니다. 신청이 들어오면 이 화면에 저절로 나타납니다.",
          "No institution is waiting for review. Applications appear here on their own.",
        );
  } else if (section === "personal") {
    if (count)
      line = t(
        `내가 답할 요청이 ${count}건 있습니다. ‘받은 요청’에서 내용을 확인하세요.`,
        `Requests that need your answer: ${count}. See “Received requests”.`,
      );
    else if (!agents.some((a) => a.state === "active")) {
      line = t(
        "내 AI를 등록하세요. 아래 ‘AI 등록하기’의 순서를 따르면 됩니다.",
        "Register your agent. Follow the steps under “Register an agent”.",
      );
      if (!admin)
        more = t(
          "기관 담당자라면 위의 ‘기관’을 누르세요.",
          "If you work for an institution, choose “Institution” above.",
        );
    } else {
      act = false;
      line = t(
        "기관이 요청하면 이 화면에 저절로 나타납니다.",
        "New requests appear here on their own.",
      );
    }
  } else if (!institution)
    line = t(
      "기관 이름을 적고 등록을 신청하세요. 운영자가 승인하면 쓸 수 있습니다.",
      "Enter your institution's name and apply. You can start once the operator approves it.",
    );
  else if (institution.state === "denied")
    line = t(
      "내용을 고쳐 다시 신청하세요.",
      "Correct the application and send it again.",
    );
  else if (institution.state !== "active") {
    act = institution.state !== "pending";
    line =
      institution.state === "pending"
        ? t(
            "운영자가 신청을 심사하고 있습니다. 끝나면 이 화면이 저절로 바뀝니다.",
            "The operator is reviewing your application. This page changes when it is done.",
          )
        : t(
            "기관 승인이 정지되었습니다. 운영자에게 문의하세요.",
            "This institution is suspended. Contact the operator.",
          );
  } else if (count)
    line = t(
      `고객이 승인한 요청이 ${count}건 있습니다. ‘보낸 요청’에서 확인 버튼을 누르세요.`,
      `Approved and ready to check: ${count}. See “Sent requests”.`,
    );
  else if (draft)
    line = t(
      "확인 문구를 고객의 AI에게 전달하고, AI가 준 서명을 붙여넣으세요.",
      "Give the challenge to the member's agent and paste the proof it returns.",
    );
  else if (rows.some((d) => ["requested", "approved"].includes(status(d)))) {
    act = false;
    line = t(
      "고객의 답을 기다리는 중입니다. 답이 오면 이 화면이 저절로 바뀝니다.",
      "Waiting for the member's answer. This page changes when it arrives.",
    );
  } else {
    act = false;
    line = t(
      "고객의 AI가 찾아오면 아래에 연결 코드를 넣으세요.",
      "When a member's agent contacts you, enter its connection code below.",
    );
  }
  return `<section class="todo ${act ? "act" : ""}"><b>${act ? t("지금 할 일", "Next step") : t("할 일 없음", "Nothing to do")}</b><p>${line}${more ? `<br>${more}` : ""}</p>${count && section !== "admin" ? btn("jump", t("해당 요청 보기", "Go to request")) : ""}</section>`;
}

function render() {
  clearTimeout(timer);
  auth.languageCode = en ? "en" : "ko"; // language of account emails
  shell();
  if (!user) return signin();
  if (!user.emailVerified) return verification();
  const tab = (k, label) =>
    `<button type="button" data-cmd="tab:${k}" class="${section === k ? "on" : ""}" ${section === k ? 'aria-current="page"' : ""}>${label}</button>`;
  const personal = section === "personal",
    manage = section === "admin";
  // Until every source has answered, a card could describe the wrong state.
  const cards = !loaded
    ? ""
    : manage
      ? [...rows]
          .sort((a, b) => (b.state === "pending") - (a.state === "pending"))
          .map(review)
          .join("")
      : rows.map(grant).join("");
  // Bring what needs an answer to the front, but never move a form in use.
  // It stays there afterwards, so a card does not jump away when pressed.
  const typing =
    !personal &&
    (draft || main.querySelector("#request input[name=code]")?.value);
  if (waiting() && !typing && !manage) front = true;
  const title = personal
    ? t("내 AI 관리", "My agents and requests")
    : manage
      ? t("기관 심사", "Institution review")
      : t("기관 창구", "Institution desk");
  const role = admin
    ? t("운영자 계정", "Operator account")
    : !personal && loaded && institution?.state === "active"
      ? t("기관 담당자", "Institution staff")
      : "";
  // Session persistence is tab-scoped. Prevent the new tab from inheriting
  // the operator's sessionStorage when opening a second sign-in.
  paint(`<div class="stack"><div class="row"><div><h1>${title}</h1><small>${role ? `<strong>${role}</strong> · ` : ""}${esc(user.email)}</small></div>${broken ? btn("reconnect", t("다시 연결", "Reconnect")) : ""}</div>
 ${stale && !broken ? `<p class="hint">${t("연결이 끊겼습니다. 마지막으로 확인한 상태이며 다시 연결되면 갱신됩니다.", "Connection lost. You are seeing the last known state. It updates when the connection returns.")}</p>` : ""}
 <nav>${tab("personal", t("개인", "Personal"))}${admin ? tab("admin", t("기관 심사", "Applications")) : tab("desk", t("기관", "Institution"))}</nav>
 ${admin ? `<small>${t("이 계정은 기관 가입을 심사합니다. 고객에게 요청을 보내려면 기관 담당자 계정이 필요합니다.", "This account reviews applications. To request a member’s approval, use the institution’s account.")} <a href="./?lang=${en ? "en" : "ko"}" target="_blank" rel="noopener noreferrer">${t("새 탭에서 기관 로그인 ↗", "Sign in as staff in a new tab ↗")}</a></small>` : ""}
 ${todo()}
 <div class="grid"><div class="stack">${personal ? myAgents() : manage ? `<div class="box stack"><h2>${t("기관 확인", "Institution review")}</h2><p>${t("담당자의 재직과 권한을 별도 채널로 확인한 후 승인하세요. 기관 정지는 미사용 위임의 확인도 중지합니다.", "Verify employment and authority independently before approval. Suspension blocks further checks.")}</p></div>` : desk()}</div>
 <div class="stack ${front ? "first" : ""}"><h2>${manage ? t("기관 목록", "Applications") : personal ? t("받은 요청", "Received requests") : t("보낸 요청", "Sent requests")}</h2>
 ${cards || `<div class="box"><p>${loaded ? t("표시할 기록이 없습니다.", "No records yet.") : t("불러오는 중…", "Loading…")}</p></div>`}
 <small>${t("최근 100건까지 표시합니다.", "Showing up to 100 recent records.")}</small></div></div></div>`);
  tick();
}

/* Data */

function unwatch() {
  round++;
  stops.forEach((stop) => stop());
  stops = [];
}
function watch() {
  unwatch();
  rows = [];
  agents = [];
  institution = null;
  loaded = broken = stale = front = false;
  const mark = round,
    uid = user.uid,
    seen = new Set();
  const list = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  const grants = (field) =>
    query(
      collection(db, "grants"),
      where(field, "==", uid),
      orderBy("created", "desc"),
      limit(100),
    );
  const sources = {
    personal: {
      agents: query(
        collection(db, "agents"),
        where("owner", "==", uid),
        limit(50),
      ),
      rows: grants("owner"),
    },
    desk: { institution: ref("institutions", uid), rows: grants("orgId") },
    admin: {
      rows: query(
        collection(db, "institutions"),
        orderBy("created", "desc"),
        limit(100),
      ),
    },
  }[section];
  const cached = {};
  for (const [name, source] of Object.entries(sources))
    stops.push(
      onSnapshot(
        source,
        { includeMetadataChanges: true },
        async (snap) => {
          if (mark !== round) return;
          cached[name] = snap.metadata.fromCache;
          stale =
            seen.size === Object.keys(sources).length &&
            Object.values(cached).some(Boolean);
          // Show only what the server confirmed.
          if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
            seen.add(name);
            if (name === "rows") rows = list(snap);
            else if (name === "agents")
              agents = list(snap).sort(
                (a, b) => a.created.toMillis() - b.created.toMillis(),
              );
            else {
              institution = snap.data();
              if (draft && draft.orgName !== institution?.name) draft = null;
            }
            await inspect();
            if (mark !== round) return;
          }
          loaded = seen.size === Object.keys(sources).length;
          render();
        },
        (e) => {
          if (mark !== round) return;
          broken = true;
          report(e);
          render();
        },
      ),
    );
  render();
}
async function enter(fresh) {
  if (!user?.emailVerified) return render();
  const person = user;
  let owner = false,
    staff = false;
  try {
    owner = (await getDocFromServer(ref("control", "owner"))).exists();
  } catch (e) {
    if (e.code !== "permission-denied") throw e;
  }
  // Institution staff start at their desk after signing in.
  if (fresh && !owner)
    staff = (await getDocFromServer(ref("institutions", person.uid))).exists();
  if (person !== user) return;
  admin = owner;
  if (staff) section = "desk";
  watch();
}
// Transactions fail when offline. An approval is never sent later by surprise.
function move(d, from, change, also) {
  return runTransaction(db, async (tx) => {
    const target = ref("grants", d.id);
    const now = (await tx.get(target)).data();
    if (!from.includes(now?.state)) throw Error("moved");
    tx.update(target, { ...change, updated: serverTimestamp() });
    also?.(tx, now);
  });
}
const put = (path, id, data) =>
  runTransaction(db, async (tx) => {
    tx.set(ref(path, id), data);
  });

// Stopping the agent is the authoritative operation and must succeed even if
// a concurrent check wins a race. Close outstanding cards separately so the
// institution can see a revocation without access to private agent records.
async function stopAgent(id) {
  const pending = rows.filter(
    (d) => mine(d) && d.agentId === id && facts(d).open,
  );
  await runTransaction(db, async (tx) => {
    tx.update(ref("agents", id), {
      state: "stopped",
      updated: serverTimestamp(),
    });
  });
  if (!pending.length) return;
  try {
    await runTransaction(db, async (tx) => {
      const current = await Promise.all(
        pending.map((d) => tx.get(ref("grants", d.id))),
      );
      for (const snap of current) {
        const d = snap.data();
        if (d && d.agentId === id && mine(d) && facts(d).open)
          tx.update(snap.ref, { state: "revoked", updated: serverTimestamp() });
      }
    });
  } catch {
    notice(
      t(
        "AI는 정지됐습니다. 일부 기관 화면에는 기한이 지날 때까지 이전 상태가 보일 수 있습니다. 필요하면 남은 요청을 직접 취소하세요.",
        "The agent is stopped. Some desks may see the previous status until expiry. You can revoke any remaining requests.",
      ),
    );
  }
}

/* Actions */

const problems = {
  "auth/configuration-not-found": [
    "관리자의 로그인 초기 설정이 필요합니다. 아직 가입할 수 없습니다.",
    "Account registration is not yet enabled by the operator.",
  ],
  "auth/email-already-in-use": [
    "이미 가입한 이메일입니다. 로그인하거나 비밀번호를 재설정하세요.",
    "This email is already registered. Sign in or reset the password.",
  ],
  "auth/too-many-requests": [
    "시도가 너무 많습니다. 잠시 후 다시 해 주세요.",
    "Too many attempts. Wait a moment and try again.",
  ],
  unavailable: [
    "서버에 연결할 수 없습니다. 다시 연결되면 현재 상태를 확인한 뒤 시도하세요.",
    "Cannot reach the server. Check the current state once you are back online, then try again.",
  ],
};
problems["auth/operation-not-allowed"] =
  problems["auth/configuration-not-found"];
problems["auth/network-request-failed"] = problems.unavailable;
function report(e) {
  const code = e.code || "";
  if (e.message === "receipt")
    notice(
      t(
        "영수증과 요청 기록이 일치하지 않습니다. 업무를 진행하지 말고 기관에 문의하세요.",
        "Receipt details do not match the request. Stop and contact the institution.",
      ),
    );
  else if (e.message === "moved")
    notice(
      t(
        "다른 화면에서 이미 처리된 요청입니다. 최신 상태를 확인하세요.",
        "This request has already changed. Check its latest status.",
      ),
    );
  else if (Object.hasOwn(problems, code)) notice(t(...problems[code]));
  else if (code.startsWith("auth/"))
    notice(
      t(
        "인증을 완료할 수 없습니다. 이메일·비밀번호와 인증 메일을 확인한 후 다시 시도하세요.",
        "Check your credentials and verification email, then try again.",
      ),
    );
  else
    notice(
      t(
        "처리할 수 없습니다. 기한이 지났거나, AI 또는 기관이 정지되었거나, 코드가 맞지 않을 수 있습니다.",
        "This could not be completed. It may have expired, the agent or institution may be stopped, or the code may be wrong.",
      ),
    );
}
async function run(work) {
  if (busy) return;
  busy = true;
  notice("");
  lock(true);
  try {
    await work();
  } catch (e) {
    report(e);
  } finally {
    busy = false;
    lock(false);
  }
}
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    done(t("복사했습니다.", "Copied."));
  } catch {
    // Browsers built into other apps often block the clipboard.
    notice(
      t(
        "이 브라우저가 복사를 막았습니다. 아래 글을 직접 복사하세요.",
        "This browser blocked copying. Copy the text below yourself.",
      ),
    );
    const text = document.createElement("textarea");
    text.readOnly = true;
    text.rows = 4;
    text.value = value;
    text.setAttribute("aria-label", t("복사할 글", "Text to copy"));
    $("#message").append(text);
    text.focus();
    text.select();
  }
}
const sure = (...lines) =>
  confirm([...lines, t("계속할까요?", "Continue?")].join("\n"));

async function act(cmd, id) {
  const d = rows.find((e) => e.id === id);
  const bot = agents.find((a) => a.id === id);
  switch (cmd) {
    case "jump": {
      const card = main.querySelector("article[data-next]");
      card?.focus({ preventScroll: true });
      card?.scrollIntoView({ block: "center" });
      return;
    }
    case "reload":
      return location.reload();
    case "flip":
      register = !register;
      return render();
    case "reset": {
      const email = main.querySelector("input[name=email]");
      if (!email.reportValidity()) return;
      await sendPasswordResetEmail(auth, email.value.trim());
      return notice(
        t(
          "메일을 보냈습니다. 받은편지함과 스팸함을 확인하세요.",
          "Email sent. Check your inbox and spam folder.",
        ),
      );
    }
    case "resend":
      await sendEmailVerification(user);
      return notice(
        t(
          "메일을 보냈습니다. 받은편지함과 스팸함을 확인하세요.",
          "Email sent. Check your inbox and spam folder.",
        ),
      );
    case "check":
      await user.reload();
      await user.getIdToken(true);
      if (!user.emailVerified)
        return notice(
          t(
            "아직 메일의 링크를 누르지 않은 것으로 나옵니다. 스팸함도 확인한 뒤 링크를 눌러 주세요.",
            "The link in the email has not been opened yet. Check your spam folder, then open the link.",
          ),
        );
      return enter();
    case "reconnect":
      return enter();
    case "tab":
      if (section === id) return;
      section = id;
      draft = null;
      return watch();
    case "teach":
      return copy(instruction());
    case "code":
      return copy(user.uid + "." + id);
    case "challenge":
      return copy(challenge(draft));
    case "discard":
      draft = null;
      return render();
    case "stop":
      if (
        !sure(
          bot.name,
          t(
            "이 AI의 모든 미완료 위임이 즉시 막힙니다. 되돌릴 수 없으며 다시 쓰려면 새로 등록해야 합니다.",
            "Every open delegation for this agent stops now. This cannot be undone. Register a new key to use it again.",
          ),
        )
      )
        return;
      return stopAgent(id);
    case "approve": {
      const agreed = main.querySelector(`[name="consent-${id}"]`).checked;
      return agreed
        ? disclose(d, ["requested"])
        : move(d, ["requested"], { state: "approved" });
    }
    case "share":
      return disclose(d, ["approved"]);
    case "revoke":
      if (!sure(d.orgName, text(d.action), text("revoked"))) return;
      return move(d, ["requested", "approved", "shared"], { state: "revoked" });
    case "use":
      return move(d, ["shared"], { state: "used" }, (tx, now) => {
        // Spend the grant only on the exact record whose signature was checked.
        if (now.proof !== d.proof || now.agentKey !== d.agentKey)
          throw Error("changed");
        tx.set(ref("receipts", id), {
          grant: id,
          orgId: d.orgId,
          orgName: d.orgName,
          owner: d.owner,
          agentId: d.agentId,
          agentName: d.agentName,
          agentKey: d.agentKey,
          action: d.action,
          proof: d.proof,
          at: serverTimestamp(),
        });
      });
    case "receipt": {
      receipts.delete(id);
      render();
      const data = (await getDocFromServer(ref("receipts", id))).data();
      const same = [
        "owner",
        "orgId",
        "orgName",
        "agentId",
        "agentName",
        "agentKey",
        "action",
        "proof",
      ].every((k) => data?.[k] === d[k]);
      if (!same || data.grant !== id || !data.at?.isEqual?.(d.updated))
        throw Error("receipt");
      receipts.set(id, {
        data,
        good:
          data.agentKey === keyOf(d) &&
          (await verify(data.agentKey, { ...data, id }, data.proof)),
      });
      return render();
    }
    case "active":
    case "denied":
    case "suspended":
      if (!sure(d.name, d.email, text(cmd))) return;
      return runTransaction(db, async (tx) => {
        const now = (await tx.get(ref("institutions", id))).data();
        // The applicant may have corrected the form since this page was drawn.
        if (now.name !== d.name || now.state !== d.state) throw Error("moved");
        tx.update(ref("institutions", id), {
          state: cmd,
          reviewed: serverTimestamp(),
        });
      });
  }
}
const disclose = (d, from) => {
  const { name, key } = registered(d);
  return move(d, from, { state: "shared", agentName: name, agentKey: key });
};

const forms = {
  async account({ email, password }) {
    if (!register)
      return signInWithEmailAndPassword(auth, email.trim(), password);
    const account = await createUserWithEmailAndPassword(
      auth,
      email.trim(),
      password,
    );
    await sendEmailVerification(account.user);
  },
  async agent({ name, key }) {
    await put("agents", doc(collection(db, "agents")).id, {
      owner: user.uid,
      name: name.trim(),
      key: key.trim(),
      state: "active",
      created: serverTimestamp(),
    });
    // The page may have been redrawn while saving. Clear the current form.
    $("#agent")?.reset();
    $("#add")?.removeAttribute("open");
    done(
      t(
        "등록했습니다. 연결 코드를 복사해 내 AI에게 알려 주세요.",
        "Registered. Copy the connection code and give it to your agent.",
      ),
    );
  },
  apply: ({ name, kind }) =>
    put("institutions", user.uid, {
      name: name.trim(),
      kind,
      email: user.email,
      state: "pending",
      created: serverTimestamp(),
    }),
  request({ code, action }) {
    const link = readLink(code);
    if (!link || link.owner === user.uid)
      return notice(
        link
          ? t(
              "내 AI에는 기관으로서 요청할 수 없습니다.",
              "You cannot send a request to your own agent.",
            )
          : t(
              "연결 코드 형식이 아닙니다. AI가 준 코드를 그대로 붙여넣으세요.",
              "That is not a connection code. Paste the agent's code as it is.",
            ),
      );
    draft = {
      id: doc(collection(db, "grants")).id,
      ...link,
      orgId: user.uid,
      orgName: institution.name,
      action,
    };
    render();
  },
  async send({ proof }) {
    const { id, ...terms } = draft;
    await put("grants", id, {
      ...terms,
      proof: proof.trim(),
      state: "requested",
      created: serverTimestamp(),
    });
    draft = null;
    render();
    done(
      t(
        "보냈습니다. 고객이 답하면 이 화면에 표시됩니다.",
        "Sent. This page updates when the member decides.",
      ),
    );
  },
};

main.addEventListener("click", (e) => {
  const cmd = e.target.closest("button")?.dataset.cmd;
  if (cmd) run(() => act(...cmd.split(":")));
});
main.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  run(() => forms[form.id](Object.fromEntries(new FormData(form))));
});
$("#lang").onclick = () => {
  en = !en;
  notice(""); // it was written in the other language
  history.replaceState(null, "", en ? "?lang=en" : "?lang=ko");
  render();
};
$("#logout").onclick = () =>
  run(() => {
    unwatch();
    return signOut(auth);
  });

async function start() {
  shell();
  if (!EMULATORS)
    try {
      const response = await fetch(
        "https://identitytoolkit.googleapis.com/v1/projects?key=" +
          encodeURIComponent(CONFIG.apiKey),
        { signal: AbortSignal.timeout(9000) },
      );
      ready =
        response.ok && Array.isArray((await response.json()).authorizedDomains);
    } catch {
      ready = false;
    }
  onAuthStateChanged(auth, async (u) => {
    unwatch();
    clearTimeout(timer);
    user = u;
    institution = null;
    rows = [];
    agents = [];
    draft = null;
    admin = register = loaded = stale = broken = false;
    section = "personal";
    signed.clear();
    receipts.clear();
    notice("");
    main.innerHTML = "";
    try {
      await enter(true);
    } catch (e) {
      broken = true;
      render();
      report(e);
    }
  });
}
start().catch(report);
