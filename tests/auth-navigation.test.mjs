import assert from "node:assert/strict";
import test from "node:test";
import { authDestination, loginHref } from "../lib/auth-navigation.ts";

test("retains the intended section and login feedback", () => {
  assert.equal(loginHref("/videos", "erro", "login"), "/entrar?voltar=%2Fvideos&erro=login");
  assert.equal(authDestination("/calendario"), "/calendario");
});

test("returns to the dashboard for destinations outside the app sections", () => {
  for (const input of ["//example.com", "https://example.com/", "/entrar", "/videos?foo=bar", ["/videos"]]) {
    assert.equal(authDestination(input), "/");
    assert.equal(loginHref(input), "/entrar");
  }
});
