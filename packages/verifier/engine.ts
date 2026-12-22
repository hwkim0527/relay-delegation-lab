// Web Crypto is available in Node 24 and in secure browser contexts.
function phoneCode(): string {
  const buffer = new Uint32Array(1);
  let value: number;
  do {
    // Sample 20 bits and reject values outside the six-digit range.
    value = crypto.getRandomValues(buffer)[0] & 0xfffff;
  } while (value < 100000 || value >= 1000000);
  return String(value);
}

export const templates = {
  show: {
    org: "theater",
    agent: "assistant-a",
    account: "T-204",
    subject: "R-204",
    action: "show.time",
    result: "19:30",
  },
  bank: {
    org: "bank",
    agent: "hanbit",
    account: "B-42",
    subject: "B-017",
    action: "filing.status",
    result: "received",
  },
  phone: {
    org: "telco",
    agent: "unknown",
    account: "P-1234",
    subject: "Basic",
    action: "plan.inquiry",
    result: "inquiry",
  },
  qr: {
    org: "city",
    agent: "unknown",
    account: "C-15",
    subject: "Q-105",
    action: "queue.status",
    result: "desk4",
  },
} as const;
export type Kind = keyof typeof templates;
type Mandate = {
  id: string;
  kind: Kind;
  created: number;
  until: number;
  max: number;
  left: number;
  agent: string;
  consent: boolean;
  status:
    | "review"
    | "active"
    | "waiting"
    | "spent"
    | "revoked"
    | "denied"
    | "expired";
  code?: string;
  // Operation ID of the desk that showed the one-time code. Only it may finish.
  presented?: string;
  waitUntil?: number;
  failures: number;
  version: number;
};
type Receipt = { id: string; at: number; action: string; status: "verified" };
type Check = {
  id: string;
  op: string;
  org: string;
  account: string;
  subject: string;
  action: string;
  agent: string;
};
type Event = { at: number; type: string; id: string; kind?: Kind };
export type State = {
  setup: number;
  agent: string;
  suspended: boolean;
  employee: boolean;
  cap: number;
  frozen: boolean;
  denied: Record<string, number[]>;
  grants: Mandate[];
  log: Event[];
  receipts: Receipt[];
  used: Record<string, { request: Check; receipt: Receipt }>;
  links: string[];
};
export function fresh(): State {
  return {
    setup: 3,
    agent: "assistant-a",
    suspended: false,
    employee: true,
    cap: 10,
    frozen: false,
    denied: {},
    grants: [],
    log: [],
    receipts: [],
    used: {},
    links: ["show", "bank"],
  };
}
const minute = 60000;
const day = (n: number) => Math.floor((n + 9 * 3600000) / 86400000);
const record = (s: State, at: number, type: string, m?: Mandate) =>
  s.log.unshift({ at, type, id: m?.id ?? "", kind: m?.kind });
const live = (m: Mandate) => ["review", "waiting", "active"].includes(m.status);
function close(m: Mandate, status: Mandate["status"]) {
  m.status = status;
  delete m.code;
  delete m.waitUntil;
}
function revoke(s: State, now: number, filter: (m: Mandate) => boolean) {
  for (const m of s.grants)
    if (live(m) && filter(m)) {
      close(m, "revoked");
      record(s, now, "revoked", m);
    }
}
function receiptsMatch(s: State) {
  // The two ledgers must be a bijection, even if they arrive out of order.
  const unmatched = new Set(Object.keys(s.used));
  if (unmatched.size !== s.receipts.length) return false;
  for (const r of s.receipts) {
    if (!unmatched.delete(r.id)) return false;
    const saved = s.used[r.id];
    if (
      saved?.request?.op !== r.id ||
      saved.receipt?.id !== r.id ||
      saved.receipt.action !== r.action ||
      saved.receipt.at !== r.at ||
      saved.receipt.status !== r.status
    )
      return false;
  }
  return unmatched.size === 0;
}
export function refresh(s: State, now: number) {
  for (const m of s.grants)
    if (live(m) && (m.until <= now || (m.waitUntil ?? Infinity) <= now)) {
      close(m, "expired");
      record(s, now, "expired", m);
    }
  // Independent mock institution ledger. A mismatch stops new issuance.
  if (!s.frozen && !receiptsMatch(s)) {
    s.frozen = true;
    revoke(s, now, () => true);
    record(s, now, "mismatch");
  }
}
function companyOK(s: State, now: number) {
  return (
    s.employee &&
    s.receipts.filter(
      (r) => r.action === templates.bank.action && day(r.at) === day(now),
    ).length < s.cap
  );
}
function blocked(s: State, agent: string, now: number) {
  const denials = s.denied[agent] ?? [];
  return (
    agent !== "unknown" &&
    denials.length >= 3 &&
    now - denials[0] < 1440 * minute
  );
}
export function proof(m: Mandate, op: string): Check {
  const { org, account, subject, action } = templates[m.kind];
  return { id: m.id, op, agent: m.agent, org, account, subject, action };
}
const refused = { status: "blocked" } as const;
const validOp = (op: string) =>
  /^[a-zA-Z0-9-]{8,80}$/.test(op) && !Object.hasOwn(Object.prototype, op);
export function verify(s: State, c: Check, now: number) {
  refresh(s, now);
  const m = s.grants.find((g) => g.id === c.id);
  if (s.frozen || !m || !validOp(c.op)) return refused;
  const expected = proof(m, c.op);
  if (
    (Object.keys(expected) as (keyof Check)[]).some((k) => expected[k] !== c[k])
  )
    return refused;
  const prior = s.used[c.op];
  if (prior)
    return prior.request.id === m.id
      ? { status: "replayed", receipt: prior.receipt }
      : refused;
  if (
    s.suspended ||
    s.setup !== 3 ||
    m.version !== 1 ||
    m.left < 1 ||
    !["active", "waiting"].includes(m.status)
  )
    return refused;
  if (m.kind === "bank" && !companyOK(s, now)) return refused;
  if (m.kind === "show" && s.agent !== m.agent) return refused;
  if (m.agent === "unknown" ? m.presented !== c.op : !s.links.includes(m.kind))
    return refused;
  if (!m.consent) {
    if (m.status !== "waiting") {
      m.status = "waiting";
      m.waitUntil = Math.min(now + 5 * minute, m.until);
      record(s, now, "waiting", m);
    }
    return { status: "waiting" };
  }
  m.left--;
  if (!m.left) close(m, "spent");
  const receipt: Receipt = {
    id: c.op,
    action: c.action,
    at: now,
    status: "verified",
  };
  s.receipts.unshift({ ...receipt });
  s.used[c.op] = { request: { ...c }, receipt };
  record(s, now, "verified", m);
  return { status: "verified", receipt, result: templates[m.kind].result };
}

type Input = Record<string, unknown>;
export function run(
  s: State,
  path: string,
  b: Input,
  now = Date.now(),
): Record<string, unknown> {
  refresh(s, now);
  const [root, id, verb] = path.split("/");
  const m = s.grants.find((g) => g.id === id);
  if (root === "state") return { status: "ok" };
  if (root === "mandates" && id === "revoke-all") {
    revoke(s, now, () => true);
    s.setup = 0;
    s.suspended = true;
    s.links = [];
    record(s, now, "paused");
    return { status: "paused" };
  }
  if (root === "agents" && id === "link") {
    if (b.step !== s.setup || s.frozen) return refused;
    if (s.setup < 2) s.setup++;
    else {
      if (b.agent !== "assistant-a" && b.agent !== "assistant-b")
        return refused;
      if (s.agent !== b.agent) revoke(s, now, (x) => x.kind === "show");
      s.agent = b.agent;
      s.setup = 3;
      s.suspended = false;
      record(s, now, "linked");
    }
    return { status: "ok" };
  }
  if (root === "company") {
    if (
      typeof b.enabled !== "boolean" ||
      typeof b.cap !== "number" ||
      !Number.isInteger(b.cap) ||
      b.cap < 1 ||
      b.cap > 10
    )
      return refused;
    s.employee = b.enabled;
    s.cap = b.cap;
    if (!s.employee) revoke(s, now, (x) => x.kind === "bank");
    record(s, now, "policy");
    return { status: "ok" };
  }
  if (root === "mandates" && m && live(m)) {
    if (verb === "revoke") {
      revoke(s, now, (x) => x.id === m.id);
      return { status: "revoked" };
    }
    if (verb === "withdraw" && m.consent) {
      m.consent = false;
      record(s, now, "withdrawn", m);
      return { status: "withdrawn" };
    }
  }
  if (s.frozen) return { status: "mismatch" };
  if (s.setup !== 3 || s.suspended) return { status: "setup" };
  if ((root === "requests" && !id) || root === "codes") {
    if (
      typeof b.kind !== "string" ||
      !Object.hasOwn(templates, b.kind) ||
      Object.keys(b).some((k) => k !== "kind")
    ) {
      record(s, now, "invalid");
      return refused;
    }
    const kind = b.kind as Kind;
    const agent = kind === "show" ? s.agent : templates[kind].agent;
    if ((root === "codes") !== (agent === "unknown")) return refused;
    if (blocked(s, agent, now)) return { status: "cooldown" };
    if (kind === "bank" && !companyOK(s, now)) {
      record(s, now, "escalated");
      return { status: "escalated" };
    }
    const existing = s.grants.find((x) => x.kind === kind && live(x));
    if (existing) return { status: "resume", id: existing.id };
    const grant: Mandate = {
      id: crypto.randomUUID(),
      kind,
      agent,
      created: now,
      until: now + 5 * minute,
      consent: false,
      max: 1,
      left: 1,
      status: "review",
      failures: 0,
      version: 1,
    };
    s.grants.unshift(grant);
    record(s, now, "review", grant);
    return { status: "review", id: grant.id };
  }
  if (
    root === "requests" &&
    m &&
    verb === "decision" &&
    (m.status === "review" || m.status === "waiting")
  ) {
    if (b.allow === false) {
      if (m.agent !== "unknown")
        s.denied[m.agent] = [
          now,
          ...(s.denied[m.agent] ?? []).filter((n) => now - n < 1440 * minute),
        ].slice(0, 3);
      close(m, "denied");
      record(s, now, "denied", m);
      return { status: "denied" };
    }
    if (b.allow !== true || (m.kind === "bank" && !companyOK(s, now)))
      return refused;
    if (m.status === "waiting") {
      if (b.consent !== true) return refused;
      m.consent = true;
      delete m.waitUntil;
    } else {
      if (b.count !== 1 && !(b.count === 5 && m.kind === "show"))
        return refused;
      m.max = m.left = b.count as number;
      m.until =
        now +
        (m.kind === "phone"
          ? 10
          : m.kind === "qr"
            ? 2
            : m.max === 5
              ? 1440
              : 30) *
          minute;
      m.consent = b.consent === true && m.agent !== "unknown";
      if (m.kind === "phone") m.code = phoneCode();
      if (m.kind === "qr") m.code = "relay:" + crypto.randomUUID();
      record(s, now, "issued", m);
    }
    m.status = "active";
    if (m.consent) record(s, now, "consent", m);
    return { status: "active", id: m.id };
  }
  if (
    root === "institutions" &&
    m &&
    verb === "link" &&
    m.status === "active" &&
    m.agent !== "unknown"
  ) {
    if (!s.links.includes(m.kind)) s.links.push(m.kind);
    record(s, now, "connected", m);
    return { status: "ok" };
  }
  if (
    root === "verifications" &&
    !id &&
    typeof b.id === "string" &&
    typeof b.op === "string"
  ) {
    const grant = s.grants.find((x) => x.id === b.id);
    if (!grant) return refused;
    // The browser plays all roles. Simulated identities are fixtures, never real credentials.
    if (
      b.org !== templates[grant.kind].org ||
      b.action !== templates[grant.kind].action ||
      b.account !== templates[grant.kind].account ||
      b.subject !== templates[grant.kind].subject ||
      b.agent !== grant.agent
    )
      return refused;
    const wrongCustomer = grant.kind === "phone" && b.customer !== "1234";
    // A retry may omit the customer, but naming another one is a new request.
    if (grant.presented && b.customer !== undefined && wrongCustomer)
      return refused;
    if (grant.agent === "unknown" && !grant.presented) {
      if (grant.status !== "active" || !grant.code) return refused;
      // Do not burn the code on an operation ID that can never succeed.
      if (!validOp(b.op) || s.used[b.op]) return refused;
      if (grant.code !== b.code || wrongCustomer) {
        if (++grant.failures >= 3) close(grant, "denied");
        record(s, now, "invalid", grant);
        return refused;
      }
      grant.presented = b.op;
      delete grant.code;
    }
    return verify(s, proof(grant, b.op), now);
  }
  return refused;
}
