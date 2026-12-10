import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import SnapshotBanner from "@/components/SnapshotBanner";
import { useAtlas } from "@/stores/atlasStore";
import PlaybackControls from "@/timeline/PlaybackControls";
import type { MapPayload, Resolution } from "@/types/atlas";

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ events: [] }), { status: 200 })));
  useAtlas.setState({ year: 618, playing: false });
});

describe("PlaybackControls", () => {
  it("accepts Chinese BCE input", () => {
    wrap(<PlaybackControls />);
    const input = screen.getByTestId("year-input");
    fireEvent.change(input, { target: { value: "前221" } });
    fireEvent.submit(input.closest("form")!);
    expect(useAtlas.getState().year).toBe(-221);
  });
  it("rejects year 0 with an explanation", () => {
    wrap(<PlaybackControls />);
    const input = screen.getByTestId("year-input");
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.submit(input.closest("form")!);
    expect(useAtlas.getState().year).toBe(618);
    expect(screen.getByText(/不存在公元0年/)).toBeInTheDocument();
  });
  it("toggles playback and steps", () => {
    wrap(<PlaybackControls />);
    fireEvent.click(screen.getByTestId("play-button"));
    expect(useAtlas.getState().playing).toBe(true);
    fireEvent.click(screen.getByLabelText("下一年"));
    expect(useAtlas.getState().year).toBe(619);
  });
});

const res = (over: Partial<Resolution>): Resolution => ({
  requested_year: -450, source_id: "hb", layer: "territory", snapshot_id: "world_bc500", valid_from: -500, valid_to: -400,
  data_year: -500, mode: "carried_forward", gap_years: 50, temporal_precision: "snapshot", caption_zh: null,
  note_zh: "沿用前500年断面（相差50年）", research_only: false, ...over,
});

describe("SnapshotBanner", () => {
  it("states the data year and the gap for carried-forward snapshots", () => {
    const payload = { year: -450, territories: { type: "FeatureCollection", features: [], resolution: res({}) } } as unknown as MapPayload;
    render(<SnapshotBanner payload={payload} loading={false} />);
    expect(screen.getByText(/相差 50 年/)).toBeInTheDocument();
    expect(screen.getByText(/沿用前500年断面/)).toBeInTheDocument();
  });
  it("flags research-only sources and unavailable data", () => {
    const payload = {
      year: -700,
      territories: { type: "FeatureCollection", features: [], resolution: res({ source_id: "toolbay", research_only: true, mode: "unavailable", note_zh: "无数据" }) },
    } as unknown as MapPayload;
    render(<SnapshotBanner payload={payload} loading={false} />);
    expect(screen.getByText("仅限研究")).toBeInTheDocument();
    expect(screen.getByText("无数据")).toBeInTheDocument();
  });
  it("can be hidden, leaves a chip with a warning dot for long gaps, and comes back on click", async () => {
    useAtlas.setState({ bannerOpen: true });
    const payload = { year: -450, territories: { type: "FeatureCollection", features: [], resolution: res({ gap_years: 50 }) } } as unknown as MapPayload;
    render(<SnapshotBanner payload={payload} loading={false} />);
    fireEvent.click(screen.getByRole("button", { name: "隐藏数据来源说明" }));
    expect(screen.queryByTestId("snapshot-banner")).toBeNull();
    expect(screen.getByTestId("snapshot-banner-warn")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "显示数据来源说明" }));
    expect(screen.getByTestId("snapshot-banner")).toBeInTheDocument();
  });
  it("shows no warning dot when the snapshot fits the year", async () => {
    useAtlas.setState({ bannerOpen: false });
    const payload = { year: -500, territories: { type: "FeatureCollection", features: [], resolution: res({ gap_years: 0, mode: "exact_snapshot" }) } } as unknown as MapPayload;
    render(<SnapshotBanner payload={payload} loading={false} />);
    expect(screen.getByTestId("snapshot-banner-chip")).toBeInTheDocument();
    expect(screen.queryByTestId("snapshot-banner-warn")).toBeNull();
    useAtlas.setState({ bannerOpen: true });
  });
});
