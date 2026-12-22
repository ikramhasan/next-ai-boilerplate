import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
} from "node:crypto";

/*
 * A software WebAuthn authenticator (ES256, "none" attestation) that sets
 * exactly the flags a test asks for. Real authenticators that skip user
 * verification (a security key without a PIN, a software key) send UP
 * without UV; this lets a test send that and see it refused.
 */

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

function head(major: number, length: number): Buffer {
  if (length < 24) {
    return Buffer.from([(major << 5) | length]);
  }
  if (length < 256) {
    return Buffer.from([(major << 5) | 24, length]);
  }
  const bytes = Buffer.alloc(3);
  bytes[0] = (major << 5) | 25;
  bytes.writeUInt16BE(length, 1);
  return bytes;
}

/** The little CBOR WebAuthn needs: ints, strings, bytes, maps. */
function cbor(value: unknown): Buffer {
  if (typeof value === "number") {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }
  if (typeof value === "string") {
    const text = Buffer.from(value);
    return Buffer.concat([head(3, text.length), text]);
  }
  if (Buffer.isBuffer(value)) {
    return Buffer.concat([head(2, value.length), value]);
  }
  if (value instanceof Map) {
    const parts = [head(5, value.size)];
    for (const [key, entry] of value) {
      parts.push(cbor(key), cbor(entry));
    }
    return Buffer.concat(parts);
  }
  throw new Error("unsupported CBOR value");
}

const sha256 = (data: Buffer | string) =>
  createHash("sha256").update(data).digest();
const b64url = (data: Buffer) => data.toString("base64url");

export class SoftAuthenticator {
  readonly credentialId = randomBytes(16);
  private readonly privateKey: KeyObject;
  private readonly coseKey: Buffer;
  private counter = 0;

  constructor(
    private readonly origin: string,
    private readonly rpId: string,
  ) {
    const { privateKey, publicKey } = generateKeyPairSync("ec", {
      namedCurve: "P-256",
    });
    const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
    this.privateKey = privateKey;
    this.coseKey = cbor(
      new Map<number, unknown>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x, "base64url")],
        [-3, Buffer.from(jwk.y, "base64url")],
      ]),
    );
  }

  /**
   * The `passkey` row Better Auth would store for this authenticator
   * (its public key as standard base64), for tests that need a passkey
   * without going through registration.
   */
  passkeyRow(userId: string) {
    return {
      userId,
      name: "Soft authenticator",
      publicKey: this.coseKey.toString("base64"),
      credentialID: b64url(this.credentialId),
      counter: 0,
      deviceType: "singleDevice",
      backedUp: false,
      transports: "internal",
    };
  }

  /** A `navigator.credentials.create()` response for these options. */
  register(options: { challenge: string }, { userVerified = true } = {}) {
    const clientData = Buffer.from(
      JSON.stringify({
        type: "webauthn.create",
        challenge: options.challenge,
        origin: this.origin,
        crossOrigin: false,
      }),
    );
    const flags = FLAG_UP | FLAG_AT | (userVerified ? FLAG_UV : 0);
    const authData = Buffer.concat([
      sha256(this.rpId),
      Buffer.from([flags]),
      Buffer.alloc(4),
      Buffer.alloc(16),
      Buffer.from([0, this.credentialId.length]),
      this.credentialId,
      this.coseKey,
    ]);
    const attestationObject = cbor(
      new Map<string, unknown>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ]),
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: "public-key",
      response: {
        clientDataJSON: b64url(clientData),
        attestationObject: b64url(attestationObject),
        transports: ["internal"],
      },
      clientExtensionResults: {},
    };
  }

  /** A `navigator.credentials.get()` response for these options. */
  authenticate(options: { challenge: string }, { userVerified = true } = {}) {
    const clientData = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: options.challenge,
        origin: this.origin,
        crossOrigin: false,
      }),
    );
    this.counter += 1;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    const flags = FLAG_UP | (userVerified ? FLAG_UV : 0);
    const authData = Buffer.concat([
      sha256(this.rpId),
      Buffer.from([flags]),
      counter,
    ]);
    const signature = sign(
      "sha256",
      Buffer.concat([authData, sha256(clientData)]),
      this.privateKey,
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: "public-key",
      response: {
        clientDataJSON: b64url(clientData),
        authenticatorData: b64url(authData),
        signature: b64url(signature),
      },
      clientExtensionResults: {},
    };
  }
}
