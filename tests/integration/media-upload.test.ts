import assert from "node:assert/strict";
import { test } from "node:test";

import { generateKeyPairSync, sign } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import { setupAuth } from "@/tests/support/integration/auth";

const authFixture = setupAuth();

test("media upload delegation requires authentication and uses OIDC for one pathname", async (t) => {
  const { ownerCookie } = authFixture();

  const { POST } = await import("@/app/api/media/upload/route");
  const originalEnv = process.env;
  const signedTokenRequests: {
    authorization: string | undefined;
    body: string;
    storeId: string | string[] | undefined;
    url: string | undefined;
  }[] = [];
  const server = createServer((incoming, response) => {
    text(incoming)
      .then((body) => {
        signedTokenRequests.push({
          authorization: incoming.headers.authorization,
          body,
          storeId: incoming.headers["x-vercel-blob-store-id"],
          url: incoming.url,
        });
        response.setHeader("content-type", "application/json");
        return response.end(
          JSON.stringify({
            clientSigningToken: "fixture-signing-key",
            delegationToken: `${Buffer.from(body).toString("base64url")}.fixture`,
            validUntil: Date.now() + 60_000,
          })
        );
      })
      .catch(() => response.writeHead(400).end());
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    process.env = originalEnv;
  });
  await listening;
  const address = server.address();
  assert.ok(address && typeof address === "object");

  process.env = {
    ...originalEnv,
    BLOB_WEBHOOK_PUBLIC_KEY: "",
    VERCEL_BLOB_API_URL: `http://127.0.0.1:${address.port}`,
  };
  delete process.env.BLOB_READ_WRITE_TOKEN;

  const pathname = "library/audit.png";
  function uploadRequest(cookie = "", blobPathname = pathname) {
    return new Request("http://localhost:3000/api/media/upload", {
      body: JSON.stringify({
        payload: {
          clientPayload: null,
          multipart: true,
          pathname: blobPathname,
        },
        type: "blob.generate-presigned-url",
      }),
      headers: { "content-type": "application/json", cookie },
      method: "POST",
    });
  }

  assert.equal((await POST(uploadRequest())).status, 401);

  const claims = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString("base64url");
  const oidcToken = `e30.${claims}.fixture`;
  process.env.BLOB_WEBHOOK_PUBLIC_KEY = "fixture-webhook-public-key";
  process.env.VERCEL_OIDC_TOKEN = oidcToken;
  delete process.env.VERCEL_OIDC_TOKEN_FILE;
  assert.equal((await POST(uploadRequest())).status, 401);
  assert.equal((await POST(uploadRequest(ownerCookie, "*"))).status, 400);
  assert.equal(signedTokenRequests.length, 0);

  const response = await POST(uploadRequest(ownerCookie));
  assert.equal(response.status, 200);
  const payload: unknown = await response.json();
  assert.match(
    JSON.stringify(payload),
    /"type":"blob\.generate-presigned-url"/
  );
  assert.match(JSON.stringify(payload), /"signature":"[^"]+"/);
  assert.doesNotMatch(JSON.stringify(payload), /fixture-signing-key/);
  assert.equal(signedTokenRequests.length, 1);
  assert.equal(signedTokenRequests[0].url, "/signed-token");
  assert.equal(signedTokenRequests[0].authorization, `Bearer ${oidcToken}`);
  assert.equal(signedTokenRequests[0].storeId, "fixture");
  assert.deepEqual(JSON.parse(signedTokenRequests[0].body), {
    allowedContentTypes: ["image/*", "audio/*", "video/*"],
    operations: ["put"],
    pathname,
  });
});

test("media upload completion verifies the original event without a session", async (t) => {
  const { POST } = await import("@/app/api/media/upload/route");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  t.mock.property(process, "env", {
    ...process.env,
    BLOB_WEBHOOK_PUBLIC_KEY: publicKey.export({ format: "pem", type: "spki" }),
  });

  const event = {
    payload: { blob: { pathname: "library/audit.png" }, tokenPayload: null },
    type: "blob.upload-completed",
  };
  const signedBody = JSON.stringify(event);
  const signature = sign(null, Buffer.from(signedBody), privateKey).toString(
    "hex"
  );
  const callbackRequest = (body: string) =>
    new Request("http://localhost:3000/api/media/upload", {
      body,
      headers: {
        "content-type": "application/json",
        "x-vercel-signature": signature,
      },
      method: "POST",
    });

  const response = await POST(callbackRequest(signedBody));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    response: "ok",
    type: "blob.upload-completed",
  });

  const tampered = await POST(
    callbackRequest(
      JSON.stringify({
        ...event,
        payload: { ...event.payload, tokenPayload: "changed" },
      })
    )
  );
  assert.equal(tampered.status, 400);
  assert.match(await tampered.text(), /media\.UPLOAD_REJECTED/u);
});
