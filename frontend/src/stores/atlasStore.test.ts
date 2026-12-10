import { useAtlas } from "./atlasStore";

describe("atlas store", () => {
  beforeEach(() => useAtlas.setState({ year: 618 }));
  it("steps across the BCE/CE boundary without year 0", () => {
    useAtlas.getState().setYear(-1);
    useAtlas.getState().step(1);
    expect(useAtlas.getState().year).toBe(1);
    useAtlas.getState().step(-1);
    expect(useAtlas.getState().year).toBe(-1);
  });
  it("clamps to the supported range", () => {
    useAtlas.getState().setYear(5000);
    expect(useAtlas.getState().year).toBe(2026);
    useAtlas.getState().setYear(-5000);
    expect(useAtlas.getState().year).toBe(-770);
  });
  it("updates and reorders layers", () => {
    const s = useAtlas.getState();
    s.setLayer("walls", { visible: false, opacity: 0.4 });
    expect(useAtlas.getState().layers.walls).toMatchObject({ visible: false, opacity: 0.4 });
    const before = useAtlas.getState().layerOrder.indexOf("walls");
    s.moveLayer("walls", 1);
    expect(useAtlas.getState().layerOrder.indexOf("walls")).toBe(before + 1);
    s.resetLayers();
    expect(useAtlas.getState().layers.walls.visible).toBe(true);
  });
  it("folds and unfolds the sidebars independently", () => {
    useAtlas.setState({ leftOpen: true, rightOpen: true });
    useAtlas.getState().togglePanel("left");
    expect(useAtlas.getState()).toMatchObject({ leftOpen: false, rightOpen: true });
    useAtlas.getState().togglePanel("right");
    useAtlas.getState().togglePanel("left");
    expect(useAtlas.getState()).toMatchObject({ leftOpen: true, rightOpen: false });
  });
  it("hides and restores the source banner", () => {
    useAtlas.getState().setBannerOpen(false);
    expect(useAtlas.getState().bannerOpen).toBe(false);
    useAtlas.getState().setBannerOpen(true);
    expect(useAtlas.getState().bannerOpen).toBe(true);
  });
  it("admin mode turns on the province layer", () => {
    useAtlas.getState().setLayer("regions", { visible: false });
    useAtlas.getState().setMapMode("admin");
    expect(useAtlas.getState().layers.regions.visible).toBe(true);
  });
});
