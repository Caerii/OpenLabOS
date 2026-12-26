import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DevicePreview } from "../src/components/DevicePreview";

const health = () =>
  Response.json({ ok: false, streaming: false, fps: 0, frameCount: 0 });
const originalDecode = HTMLImageElement.prototype.decode;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (originalDecode) HTMLImageElement.prototype.decode = originalDecode;
  else delete (HTMLImageElement.prototype as Partial<HTMLImageElement>).decode;
});

describe("DevicePreview polling fallback", () => {
  it("keeps a non-image response hidden and reports the frame error", async () => {
    const createObjectURL = vi.fn(() => "blob:invalid-frame");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/preview/health")
        ? health()
        : new Response("upstream unavailable", {
            headers: { "content-type": "text/html" },
          }),
    ));
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL: vi.fn() });

    render(<DevicePreview manageCamera={false} pollIntervalMs={60_000} />);

    await waitFor(() => {
      expect(screen.getByText("Preview endpoint did not return an image")).toBeInTheDocument();
    });
    expect(screen.getByText("Waiting for a valid camera frame")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Live device camera preview" })).toHaveClass("opacity-0");
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("shows a decoded image response as a live polling frame", async () => {
    const createObjectURL = vi.fn(() => "blob:valid-frame");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/preview/health")
        ? health()
        : new Response(new Blob(["jpeg bytes"], { type: "image/jpeg" }), {
            headers: { "content-type": "image/jpeg" },
          }),
    ));
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL: vi.fn() });
    HTMLImageElement.prototype.decode = vi.fn().mockResolvedValue(undefined);

    render(<DevicePreview manageCamera={false} pollIntervalMs={60_000} />);

    await waitFor(() => {
      expect(screen.getByRole("img", { name: "Live device camera preview" })).toHaveAttribute(
        "src",
        "blob:valid-frame",
      );
      expect(screen.getByText(/polling · .* fps/)).toBeInTheDocument();
    });
    expect(screen.queryByText("Waiting for a valid camera frame")).not.toBeInTheDocument();
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
