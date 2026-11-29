import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const account = {
  id: "39d4669a-784a-42c8-985f-d8f60f7d0413",
  email: "teste@example.invalid",
  email_confirmed_at: new Date().toISOString(),
  app_metadata: {},
  user_metadata: {},
};
const product = {
  id: "39d4669a-784a-42c8-985f-d8f60f7d0411",
  name: "Organizador",
};

async function listen(server) {
  server.listen(0, "127.0.0.1");
  const [error] = await once(server, "listening");
  assert.equal(error, undefined);
  return server.address().port;
}

async function startPort() {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

test(
  "uploads a product photo, queues a scene and displays its result",
  { timeout: 45000 },
  async (t) => {
    let job;
    const base64 = (data) =>
      Buffer.from(JSON.stringify(data)).toString("base64url");
    const token = [
      base64({ alg: "HS256" }),
      base64({
        sub: account.id,
        email: account.email,
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
      "dGVzdA",
    ].join(".");

    const supabase = createServer(async (request, response) => {
      const url = new URL(request.url, "http://127.0.0.1");
      const send = (json) => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify(json));
      };
      switch (url.pathname) {
        case "/auth/v1/token":
          return send({
            user: account,
            access_token: token,
            refresh_token: "test",
            expires_in: 300,
            token_type: "bearer",
          });
        case "/auth/v1/user":
          return send(account);
        case "/rest/v1/products":
          return send([product]);
        case "/rest/v1/video_jobs": {
          if (request.method === "GET") return send(job ? [job] : []);
          if (request.headers.apikey !== "test-db-secret") {
            response.statusCode = 403;
            return send({ message: "Server credential required" });
          }
          const chunks = [];
          for await (const chunk of request) chunks.push(chunk);
          job = {
            ...job,
            ...JSON.parse(Buffer.concat(chunks).toString()),
            updated_at: new Date().toISOString(),
          };
          response.writeHead(204).end();
          return;
        }
        default:
          return send([]);
      }
    });
    const mockPort = await listen(supabase);
    t.after(() => supabase.close());
    const appPort = await startPort();
    const origin = "http://127.0.0.1:" + appPort;
    const preload = fileURLToPath(new URL("./fal-mock.cjs", import.meta.url));
    const app = spawn(
      process.execPath,
      [
        "--require",
        preload,
        "node_modules/next/dist/bin/next",
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        String(appPort),
      ],
      {
        env: {
          ...process.env,
          NEXT_TELEMETRY_DISABLED: "1",
          NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:" + mockPort,
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-public",
          SUPABASE_SECRET_KEY: "test-db-secret",
          FAL_KEY: "test-fal",
          AI_VIDEO_ENABLED_EMAILS: account.email,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let output = "";
    app.stdout.on("data", (chunk) => {
      output += chunk;
    });
    app.stderr.on("data", (chunk) => {
      output += chunk;
    });
    t.after(() => app.kill());
    let ready = false;
    for (let attempt = 0; attempt < 40 && app.exitCode === null; attempt++) {
      try {
        ready = (await fetch(origin)).ok;
      } catch {}
      if (ready) break;
      await delay(250);
    }
    assert.ok(ready, output || "Next.js did not start");

    const browser = await chromium.launch({
      executablePath: process.env.ACLA_E2E_CHROMIUM,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 390, height: 850 },
    });
    page.setDefaultTimeout(9000);
    await page.goto(origin + "/entrar?voltar=%2Fvideos", {
      waitUntil: "networkidle",
    });
    await page.getByLabel("E-mail").fill(account.email);
    await page.getByLabel("Senha").fill("test-only-password");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL(origin + "/videos");

    const panel = page
      .locator("section.panel")
      .filter({ hasText: "Gerar cena com IA" });
    await panel.locator("select[name=product_id]").selectOption(product.id);
    await panel
      .locator("input[name=photo]")
      .setInputFiles("public/icon-512.png");
    await panel.locator("textarea[name=prompt]").fill("Câmera lenta");
    await panel
      .getByRole("button", { name: "Enviar foto e gerar cena" })
      .click();
    await page.getByText("Cena IA · Organizador", { exact: true }).waitFor();
    assert.equal(job.provider, "fal");
    assert.equal(job.status, "queued");
    assert.ok(job.provider_request_id);

    await page
      .getByRole("button", { name: "Consultar provedor", exact: true })
      .click();
    const result = page.getByRole("link", { name: "Abrir vídeo gerado" });
    await result.waitFor();
    assert.equal(job.status, "completed");
    assert.equal(
      await result.getAttribute("href"),
      "https://v3.fal.media/files/test.mp4",
    );
  },
);
