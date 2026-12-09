import { test, expect } from "bun:test";
import { getAccountAuthError } from "./accountAuthResult";

test("an unregistered mobile login stays a signup outcome, not a successful sign-in", () => {
  expect(getAccountAuthError({
    error: "You're not registered yet. Let's complete your signup!",
    code: "NOT_REGISTERED",
  })?.code).toBe("NOT_REGISTERED");
});

test("a valid account response is not treated as an error", () => {
  expect(getAccountAuthError({ email: "student@example.test", student: { id: "test" } })).toBeNull();
});