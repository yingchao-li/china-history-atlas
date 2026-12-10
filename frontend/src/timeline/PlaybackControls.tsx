import { ChevronFirst, ChevronLast, Pause, Play, Rewind, SkipBack, SkipForward } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { useEventTimeline } from "@/hooks/useAtlasData";
import { useT } from "@/lib/i18n";
import { formatYear, parseYearInput } from "@/lib/years";
import { useAtlas } from "@/stores/atlasStore";

const SPEEDS = [1, 2, 5, 10, 25, 50];

export default function PlaybackControls() {
  const t = useT();
  const year = useAtlas((s) => s.year);
  const setYear = useAtlas((s) => s.setYear);
  const playing = useAtlas((s) => s.playing);
  const direction = useAtlas((s) => s.direction);
  const speed = useAtlas((s) => s.speed);
  const setPlaying = useAtlas((s) => s.setPlaying);
  const setDirection = useAtlas((s) => s.setDirection);
  const setSpeed = useAtlas((s) => s.setSpeed);
  const step = useAtlas((s) => s.step);
  const events = useEventTimeline();
  const [draft, setDraft] = useState(String(year));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setDraft(year < 0 ? `前${-year}` : String(year)), [year]);

  const commit = () => {
    const y = parseYearInput(draft);
    if (y === null || y < -770 || y > 2026) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setYear(y);
  };

  const jumpEvent = (dir: 1 | -1) => {
    const ys = [...new Set((events.data?.events ?? []).map((e) => e.year))].sort((a, b) => a - b);
    const next = dir > 0 ? ys.find((y) => y > year) : [...ys].reverse().find((y) => y < year);
    if (next !== undefined) setYear(next);
  };

  return (
    <div className="flex flex-wrap items-center gap-1" data-testid="playback">
      <Tip content="上一个事件">
        <Button size="icon" variant="ghost" aria-label="上一个事件" onClick={() => jumpEvent(-1)}>
          <ChevronFirst size={17} strokeWidth={1.8} />
        </Button>
      </Tip>
      <Tip content={`${t("stepBack")}（←，Shift+← 十年）`}>
        <Button size="icon" variant="ghost" aria-label={t("stepBack")} onClick={() => step(-1)}>
          <SkipBack size={16} strokeWidth={1.8} />
        </Button>
      </Tip>
      <Tip content={t("reverse")}>
        <Button
          size="icon"
          variant={playing && direction < 0 ? "active" : "ghost"}
          aria-label={t("reverse")}
          onClick={() => {
            setDirection(-1);
            setPlaying(!(playing && direction < 0));
          }}
        >
          <Rewind size={16} strokeWidth={1.8} />
        </Button>
      </Tip>
      <Button
        size="round"
        variant="default"
        className="mx-0.5 h-10 w-10"
        aria-label={playing && direction > 0 ? t("pause") : t("play")}
        data-testid="play-button"
        onClick={() => {
          setDirection(1);
          setPlaying(!(playing && direction > 0));
        }}
      >
        {playing && direction > 0 ? <Pause size={17} fill="currentColor" strokeWidth={0} /> : <Play size={17} fill="currentColor" strokeWidth={0} className="translate-x-[1px]" />}
      </Button>
      <Tip content={`${t("stepFwd")}（→）`}>
        <Button size="icon" variant="ghost" aria-label={t("stepFwd")} onClick={() => step(1)}>
          <SkipForward size={16} strokeWidth={1.8} />
        </Button>
      </Tip>
      <Tip content="下一个事件">
        <Button size="icon" variant="ghost" aria-label="下一个事件" onClick={() => jumpEvent(1)}>
          <ChevronLast size={17} strokeWidth={1.8} />
        </Button>
      </Tip>
      <label className="ml-3 flex items-center gap-1.5 text-[12px] text-ink-soft">
        {t("speed")}
        <select
          className="field"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
          aria-label={t("speed")}
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s} 年/帧
            </option>
          ))}
        </select>
      </label>
      <form
        className="ml-2 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          commit();
        }}
      >
        <input
          aria-label="输入年份"
          data-testid="year-input"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setInvalid(false);
          }}
          onBlur={commit}
          aria-invalid={invalid}
          className="field w-[104px] tabular-nums"
          placeholder="如 前221 或 1855"
        />
        {invalid && <span className="text-[11.5px] text-cinnabar anim-fade">年份需在前770—2026之间，且不存在公元0年</span>}
      </form>
      <span className="sr-only" aria-live="polite">
        {formatYear(year)}
      </span>
    </div>
  );
}
