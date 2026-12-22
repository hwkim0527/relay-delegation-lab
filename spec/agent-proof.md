# Agent proof · v1

How an institution can tell that the agent in front of it is the one a member registered, and that the member approved this one task. The [cloud portal](../apps/portal/README.md) uses this. The browser simulation does not.

## What is established

| Question | Evidence |
| --- | --- |
| Which agent? | It holds the private key whose public half the member registered. |
| Which request? | The signature covers one delegation ID, member, agent, institution and task. |
| Did the owner agree? | The signed-in member approved the task and separately agreed to share. |
| Is it still valid? | The agent and institution are active, the deadline has not passed, and the check is unspent. |

It does **not** establish the member's legal name, whether a person may act for a company, which company's model is running, whether the agent behaves well, or whether an act is legally binding. Anyone who copies the private key can sign as that agent until its owner stops it.

The agent must be able to run a Node.js command and keep a private file between sessions, such as a coding or desktop agent. An ordinary web chat usually cannot, so it cannot hold a key.

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant I as Institution
    participant P as Portal
    participant O as Owner
    A->>A: Create a key pair, keep the private key
    O->>P: Register the public key, get a connection code
    O->>A: Hand over the connection code
    A->>I: Present the connection code
    I->>A: Challenge for one task
    A->>I: Proof (signature)
    I->>P: Request with the proof
    P->>O: Shown as signed by your agent, or not
    O->>P: Approve, and choose whether to share
    P->>I: Agent name and public key, only after consent
    I->>P: Verify the proof, spend the one check
    P-->>O: Receipt with the same proof
```

## Formats

- **Public key** — P-256, uncompressed point, base64url. 87 characters starting with `B`.
- **Connection code** — `<member ID>.<registration ID>`. It is a locator, not a secret and not proof.
- **Challenge** — `yma1.` followed by base64url of the UTF-8 JSON array `[delegation ID, member ID, registration ID, institution ID, institution name, task]`. Only the exact text that [`challenge()`](../packages/proof/proof.ts) writes is accepted.
- **Proof** — ECDSA with SHA-256 over the challenge text, as 64 raw bytes in base64url. 86 characters.

The [agent tool](../packages/proof/cli.ts) refuses to sign anything except a challenge that names its own linked registration, and shows the institution and task first.

## Who checks what

Firestore rules enforce who may act, the order of steps, deadlines, single use, and that the shared key is the registered one. **Rules cannot verify a signature.** The owner's page verifies it before offering approval. The institution's page verifies it before offering the check. The receipt stores the proof and key so either side can verify again.

A modified client could therefore record a request with an invalid proof. It would show as invalid to the other party and in the receipt. An institution that acts on a delegation should verify the proof in its own system instead of trusting a screen.

## 요약

AI 이름이 아니라 **전자 열쇠의 서명**으로 확인합니다. 본인이 등록한 AI인지, 이 요청에 서명했는지, 본인이 승인하고 결과 제공에 동의했는지를 확인합니다. 실명, 회사를 대신할 권한, AI를 만든 회사, 법적 효력은 확인하지 않습니다. 서명은 본인과 기관의 화면이 각각 검사하며, 영수증에 남아 나중에 다시 검사할 수 있습니다.
