import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest, onSuccessfulWrite } from "../api-client";

type Call = { url: string; init: RequestInit };

function stubFetch(
  respond: (url: string) => { status: number; body?: BodyInit } = () => ({
    status: 200,
    body: "{}",
  }),
) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      calls.push({ url, init });
      const { status, body } = respond(url);
      return new Response(status === 204 ? null : (body ?? "{}"), { status });
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  onSuccessfulWrite(null);
});

describe("onSuccessfulWrite", () => {
  it("fires after successful writes only", async () => {
    stubFetch();
    const writes: string[] = [];
    onSuccessfulWrite((path) => writes.push(path));

    await apiRequest("/members");
    await apiRequest("/members", { method: "POST", body: { name: "A" } });
    await apiRequest("/members/1", { method: "DELETE" });

    expect(writes).toEqual(["/members", "/members/1"]);
  });

  it("ignores auth calls and failed writes", async () => {
    stubFetch((url) =>
      url.endsWith("/members")
        ? { status: 422, body: '{"detail":"bad"}' }
        : { status: 200 },
    );
    const writes: string[] = [];
    onSuccessfulWrite((path) => writes.push(path));

    await apiRequest("/auth/logout", { method: "POST" });
    await expect(
      apiRequest("/members", { method: "POST", body: {} }),
    ).rejects.toThrow("bad");

    expect(writes).toEqual([]);
  });
});

describe("multipart and blob", () => {
  it("sends FormData as-is, without a JSON content type", async () => {
    const calls = stubFetch(() => ({ status: 201, body: "[]" }));
    const form = new FormData();
    form.append("files", new Blob(["x"]), "a.pdf");

    await apiRequest("/upload", { method: "POST", body: form });

    expect(calls[0].init.body).toBe(form);
    expect(calls[0].init.headers).toBeUndefined();
    expect(calls[0].init.credentials).toBe("include");
  });

  it("returns a Blob when asked", async () => {
    stubFetch(() => ({ status: 200, body: "%PDF-1.4" }));
    const blob = await apiRequest<Blob>("/attachments/1/download", {
      responseType: "blob",
    });
    expect(await blob.text()).toBe("%PDF-1.4");
  });
});
