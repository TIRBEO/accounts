/**
 * The auth form validators — the gate every signup and login passes through.
 * These are pure, so they can be pinned exactly: what counts as a usable email,
 * how weak a password has to be before it is refused, which codes verify. A
 * regression here silently lets bad credentials through or locks a real user
 * out, so each rule gets its boundary tested, not just its happy path.
 */
import { describe, it, expect } from "vitest";
import {
  validateEmail,
  validatePassword,
  validateConfirmPassword,
  validateUsername,
  validateName,
  validateVerificationCode,
  validateTwoFactorCode,
  formatBackupCode,
  validateBackupCode,
  validateDob,
  validateSignupEmailDomain,
  isSignupEmailDomainAllowed,
} from "./validations";

describe("validateEmail", () => {
  it("requires something", () => expect(validateEmail("   ")).toMatch(/required/i));
  it("accepts a normal address", () => expect(validateEmail("ada@example.com")).toBeUndefined());
  it("rejects a missing domain dot", () => expect(validateEmail("ada@example")).toMatch(/valid/i));
  it("rejects an over-long address", () =>
    expect(validateEmail(`${"a".repeat(250)}@x.io`)).toMatch(/too long/i));
});

describe("validatePassword", () => {
  it("asks for one", () => expect(validatePassword("").error).toMatch(/required/i));
  it("refuses anything under 8", () => expect(validatePassword("short1A").error).toMatch(/at least 8/i));
  it("caps length at 128", () => expect(validatePassword("A1a".repeat(50)).error).toMatch(/too long/i));
  it("refuses a weak-but-long-enough password", () => {
    // lowercase only, no digits/symbols/length bonus → strength stays below 3
    const r = validatePassword("aaaaaaaa");
    expect(r.strength).toBeLessThan(3);
    expect(r.error).toMatch(/too weak/i);
  });
  it("accepts a mixed password with upper + digit", () => {
    const r = validatePassword("Sunset42!");
    expect(r.error).toBeUndefined();
    expect(r.strength).toBeGreaterThanOrEqual(3);
  });
  it("rewards length ≥12 with the top strength", () => {
    expect(validatePassword("Correct-Horse9").strength).toBe(4);
  });
});

describe("validateConfirmPassword", () => {
  it("needs a confirmation", () => expect(validateConfirmPassword("a1b2c3d4", "")).toMatch(/confirm/i));
  it("catches a mismatch", () => expect(validateConfirmPassword("hunter2!!x", "hunter2!?x")).toMatch(/do not match/i));
  it("passes when equal", () => expect(validateConfirmPassword("same-pass-1", "same-pass-1")).toBeUndefined());
});

describe("validateUsername", () => {
  it("requires one", () => expect(validateUsername("")).toMatch(/required/i));
  it("needs at least 3", () => expect(validateUsername("ab")).toMatch(/at least 3/i));
  it("caps at 30", () => expect(validateUsername("u".repeat(31))).toMatch(/30 characters/i));
  it("allows only letters, numbers, - and _", () => expect(validateUsername("bad name!")).toMatch(/letters/i));
  it("cannot start with - or _", () => expect(validateUsername("_lead")).toMatch(/hyphen or underscore/i));
  it("accepts a normal handle", () => expect(validateUsername("ada_lint-9")).toBeUndefined());
});

describe("validateName", () => {
  it("is optional (empty passes)", () => expect(validateName("", "First name")).toBeUndefined());
  it("caps at 100", () => expect(validateName("n".repeat(101), "First name")).toMatch(/100 characters/i));
  it("refuses digits", () => expect(validateName("Ada 2", "First name")).toMatch(/cannot contain numbers/i));
});

describe("code validators", () => {
  it("verification code needs exactly six digits", () => {
    expect(validateVerificationCode("12345a")).toMatch(/only numbers/i);
    expect(validateVerificationCode("12345")).toMatch(/6 digits/i);
    expect(validateVerificationCode("123456")).toBeUndefined();
  });
  it("2FA code follows the same shape", () => {
    expect(validateTwoFactorCode("")).toMatch(/required/i);
    expect(validateTwoFactorCode("000000")).toBeUndefined();
  });
});

describe("backup codes", () => {
  it("formats sixteen hex chars into four dash groups", () => {
    expect(formatBackupCode("a9ccb08c9939bdaa")).toBe("A9CC-B08C-9939-BDAA");
  });
  it("strips junk and truncates to sixteen", () => {
    expect(formatBackupCode("a9cc b08c-9939bdaaEXTRA")).toBe("A9CC-B08C-9939-BDAA");
  });
  it("accepts a code typed without dashes", () => {
    expect(validateBackupCode("a9ccb08c9939bdaa")).toBeUndefined();
    expect(validateBackupCode("A9CC-B08C-9939-BDAA")).toBeUndefined();
  });
  it("refuses a short code", () => expect(validateBackupCode("abcd")).toMatch(/16 characters/i));
});

describe("signup email provider", () => {
  it("accepts Tirbeo's own domains and major providers", () => {
    for (const email of ["ada@tirbeo.com", "ada@tirbeo.app", "ada@gmail.com", "ada@proton.me", "ada@icloud.com"]) {
      expect(validateSignupEmailDomain(email)).toBeUndefined();
    }
  });

  it("refuses a domain the API would reject at the final submit", () => {
    expect(validateSignupEmailDomain("ada@example.com")).toMatch(/major email provider/i);
    expect(isSignupEmailDomainAllowed("ADA@EXAMPLE.COM")).toBe(false);
  });

  it("leaves an empty value to validateEmail", () => {
    expect(validateSignupEmailDomain("   ")).toBeUndefined();
  });
});

describe("validateDob", () => {
  it("requires a date", () => expect(validateDob("")).toMatch(/required/i));
  it("refuses under-13", () => {
    const recent = new Date(Date.now() - 12 * 365 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    expect(validateDob(recent)).toMatch(/13 years old/i);
  });
  it("accepts an adult birthday", () => expect(validateDob("1990-05-15")).toBeUndefined());
});
